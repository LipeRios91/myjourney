using System.IO;
using System.Threading;
using NAudio.CoreAudioApi;
using NAudio.Wave;
using NAudio.Wave.SampleProviders;

namespace MicRecorder.Audio;

public sealed class RecorderSettings
{
    public required string OutputPath { get; init; }

    /// <summary>RMS (0..1) abaixo do qual mic e sistema são considerados em silêncio.</summary>
    public double SilenceThreshold { get; init; } = 0.02;

    /// <summary>Silêncio contínuo nas duas fontes que dispara <see cref="DualSourceRecorder.LongSilenceDetected"/>; null = nunca.</summary>
    public TimeSpan? AutoStopAfterSilence { get; init; }

    public int SampleRate { get; init; } = 48000;
}

/// <summary>
/// Grava simultaneamente o microfone (o que o usuário fala) e a saída de áudio do
/// sistema (o que o usuário ouve) num único arquivo WAV estéreo contínuo —
/// canal esquerdo = mic, canal direito = sistema — do início ao fim da reunião.
/// </summary>
public sealed class DualSourceRecorder : IDisposable
{
    private static readonly TimeSpan HeaderFlushInterval = TimeSpan.FromSeconds(10);

    private readonly RecorderSettings _settings;
    private readonly object _sync = new();

    private WasapiCapture? _micCapture;
    private WasapiLoopbackCapture? _systemCapture;
    private BufferedWaveProvider? _micRawBuffer;
    private BufferedWaveProvider? _systemRawBuffer;
    private ISampleProvider? _micSampleProvider;
    private ISampleProvider? _systemSampleProvider;

    private WaveFileWriter? _writer;
    private Thread? _mixerThread;
    private volatile bool _running;
    private volatile float _micGain = 1f;
    private int _stoppedSourceCount;
    private long _framesWritten;
    private DateTime _lastActivityUtc;
    private DateTime _lastFlushUtc;
    private bool _longSilenceRaised;

    public event EventHandler<float>? MicLevelChanged;
    public event EventHandler<float>? SystemLevelChanged;
    public event EventHandler? LongSilenceDetected;
    public event EventHandler<Exception>? ErrorOccurred;
    public event EventHandler? Stopped;

    public bool IsRecording { get; private set; }

    /// <summary>Multiplicador aplicado ao microfone (sensibilidade); pode mudar durante a gravação.</summary>
    public float MicGain
    {
        get => _micGain;
        set => _micGain = Math.Clamp(value, 0.1f, 8f);
    }

    public TimeSpan Recorded => TimeSpan.FromSeconds((double)Interlocked.Read(ref _framesWritten) / _settings.SampleRate);

    public DualSourceRecorder(RecorderSettings settings)
    {
        _settings = settings;
        Directory.CreateDirectory(Path.GetDirectoryName(settings.OutputPath)!);
    }

    public void Start(MMDevice micDevice, MMDevice? systemRenderDevice)
    {
        if (IsRecording) return;

        _micCapture = new WasapiCapture(micDevice, false, 100);
        _systemCapture = systemRenderDevice is not null
            ? new WasapiLoopbackCapture(systemRenderDevice)
            : new WasapiLoopbackCapture();

        _micRawBuffer = CreateRawBuffer(_micCapture.WaveFormat);
        _systemRawBuffer = CreateRawBuffer(_systemCapture.WaveFormat);

        _micSampleProvider = BuildMonoResampledChain(_micRawBuffer);
        _systemSampleProvider = BuildMonoResampledChain(_systemRawBuffer);

        _micCapture.DataAvailable += OnMicDataAvailable;
        _systemCapture.DataAvailable += OnSystemDataAvailable;
        _micCapture.RecordingStopped += OnAnySourceStopped;
        _systemCapture.RecordingStopped += OnAnySourceStopped;

        // 16-bit PCM: metade do tamanho de float, e ainda sobra qualidade para voz
        _writer = new WaveFileWriter(_settings.OutputPath, new WaveFormat(_settings.SampleRate, 16, 2));
        _framesWritten = 0;
        _lastActivityUtc = DateTime.UtcNow;
        _lastFlushUtc = DateTime.UtcNow;
        _longSilenceRaised = false;
        _stoppedSourceCount = 0;
        _running = true;

        _micCapture.StartRecording();
        _systemCapture.StartRecording();

        _mixerThread = new Thread(MixerLoop) { IsBackground = true, Name = "MicRecorder-Mixer" };
        _mixerThread.Start();

        IsRecording = true;
    }

    public void Stop()
    {
        if (!IsRecording) return;
        _micCapture?.StopRecording();
        _systemCapture?.StopRecording();
    }

    private static BufferedWaveProvider CreateRawBuffer(WaveFormat format) => new(format)
    {
        BufferDuration = TimeSpan.FromSeconds(5),
        DiscardOnBufferOverflow = true,
        ReadFully = true
    };

    private ISampleProvider BuildMonoResampledChain(BufferedWaveProvider rawBuffer)
    {
        ISampleProvider sampleProvider = rawBuffer.ToSampleProvider();

        if (sampleProvider.WaveFormat.Channels > 1)
        {
            sampleProvider = new MonoMixSampleProvider(sampleProvider);
        }

        if (sampleProvider.WaveFormat.SampleRate != _settings.SampleRate)
        {
            sampleProvider = new WdlResamplingSampleProvider(sampleProvider, _settings.SampleRate);
        }

        return sampleProvider;
    }

    private void OnMicDataAvailable(object? sender, WaveInEventArgs e)
    {
        _micRawBuffer!.AddSamples(e.Buffer, 0, e.BytesRecorded);
        var rms = AudioLevel.ComputeRms(e.Buffer, e.BytesRecorded, _micCapture!.WaveFormat) * _micGain;
        MicLevelChanged?.Invoke(this, Math.Min(1f, rms * 6f));
    }

    private void OnSystemDataAvailable(object? sender, WaveInEventArgs e)
    {
        _systemRawBuffer!.AddSamples(e.Buffer, 0, e.BytesRecorded);
        SystemLevelChanged?.Invoke(this, Math.Min(1f, AudioLevel.ComputeRms(e.Buffer, e.BytesRecorded, _systemCapture!.WaveFormat) * 6f));
    }

    private void MixerLoop()
    {
        const int tickMs = 20;
        int frameCount = _settings.SampleRate * tickMs / 1000;
        var micFrames = new float[frameCount];
        var sysFrames = new float[frameCount];
        var interleaved = new float[frameCount * 2];

        while (_running)
        {
            Thread.Sleep(tickMs);

            try
            {
                _micSampleProvider!.Read(micFrames, 0, frameCount);
                _systemSampleProvider!.Read(sysFrames, 0, frameCount);
            }
            catch (Exception ex)
            {
                ErrorOccurred?.Invoke(this, ex);
                continue;
            }

            var gain = _micGain;
            for (int i = 0; i < frameCount; i++)
            {
                interleaved[i * 2] = Math.Clamp(micFrames[i] * gain, -1f, 1f);
                interleaved[i * 2 + 1] = sysFrames[i];
            }

            bool isActive = AudioLevel.ComputeRms(micFrames, frameCount) * gain >= _settings.SilenceThreshold
                            || AudioLevel.ComputeRms(sysFrames, frameCount) >= _settings.SilenceThreshold;

            var now = DateTime.UtcNow;
            bool raiseLongSilence = false;

            lock (_sync)
            {
                if (_writer is null) continue;

                try
                {
                    _writer.WriteSamples(interleaved, 0, interleaved.Length);
                    Interlocked.Add(ref _framesWritten, frameCount);

                    // atualiza o cabeçalho do WAV: se o PC desligar no meio, o arquivo continua abrível
                    if (now - _lastFlushUtc >= HeaderFlushInterval)
                    {
                        _writer.Flush();
                        _lastFlushUtc = now;
                    }
                }
                catch (Exception ex)
                {
                    ErrorOccurred?.Invoke(this, ex);
                }

                if (isActive)
                {
                    _lastActivityUtc = now;
                    _longSilenceRaised = false;
                }
                else if (!_longSilenceRaised
                         && _settings.AutoStopAfterSilence is { } limit
                         && now - _lastActivityUtc >= limit)
                {
                    _longSilenceRaised = true;
                    raiseLongSilence = true;
                }
            }

            if (raiseLongSilence)
            {
                LongSilenceDetected?.Invoke(this, EventArgs.Empty);
            }
        }
    }

    private void OnAnySourceStopped(object? sender, StoppedEventArgs e)
    {
        if (e.Exception is not null)
        {
            ErrorOccurred?.Invoke(this, e.Exception);
        }

        // se uma fonte parar (ex: dispositivo desconectado), força a outra a parar também
        if (ReferenceEquals(sender, _micCapture))
        {
            _systemCapture?.StopRecording();
        }
        else if (ReferenceEquals(sender, _systemCapture))
        {
            _micCapture?.StopRecording();
        }

        if (Interlocked.Increment(ref _stoppedSourceCount) < 2) return;

        _running = false;
        _mixerThread?.Join(500);

        lock (_sync)
        {
            _writer?.Dispose();
            _writer = null;
        }

        IsRecording = false;

        _micCapture?.Dispose();
        _micCapture = null;
        _systemCapture?.Dispose();
        _systemCapture = null;

        Stopped?.Invoke(this, EventArgs.Empty);
    }

    public void Dispose()
    {
        Stop();
        _running = false;
        _mixerThread?.Join(500);
        lock (_sync)
        {
            _writer?.Dispose();
            _writer = null;
        }
        _micCapture?.Dispose();
        _systemCapture?.Dispose();
    }
}
