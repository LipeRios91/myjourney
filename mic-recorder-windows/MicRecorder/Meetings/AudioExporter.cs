using System.IO;
using MicRecorder.Audio;
using NAudio.MediaFoundation;
using NAudio.Wave;
using NAudio.Wave.SampleProviders;

namespace MicRecorder.Meetings;

/// <summary>Trecho mantido no áudio do Whisper: começa em <see cref="OutputStart"/> lá e corresponde a <see cref="SourceStart"/> na gravação real.</summary>
public readonly record struct KeptSpan(double OutputStart, double SourceStart);

public sealed class ExportedAudio
{
    public required string ArchivePath { get; init; }
    public required string WhisperWavPath { get; init; }
    public required IReadOnlyList<KeptSpan> TimeMap { get; init; }

    /// <summary>RMS por janela de <see cref="EnvelopeWindowSeconds"/> em cada canal da gravação original.</summary>
    public required float[] MicEnvelope { get; init; }
    public required float[] SystemEnvelope { get; init; }
    public const double EnvelopeWindowSeconds = 0.1;

    public TimeSpan Duration { get; init; }

    /// <summary>Converte um instante do áudio do Whisper (com silêncios encurtados) para o instante real da reunião.</summary>
    public TimeSpan ToSourceTime(TimeSpan whisperTime)
    {
        var t = whisperTime.TotalSeconds;
        KeptSpan span = TimeMap.Count > 0 ? TimeMap[0] : new KeptSpan(0, 0);
        foreach (var candidate in TimeMap)
        {
            if (candidate.OutputStart > t) break;
            span = candidate;
        }
        return TimeSpan.FromSeconds(span.SourceStart + (t - span.OutputStart));
    }
}

public static class AudioExporter
{
    private const int WhisperSampleRate = 16000;
    private const double KeepSilenceSeconds = 1.0;

    public static ExportedAudio Export(string stereoWavPath, string workFolder, double silenceThreshold, IProgress<double>? progress = null)
    {
        // uma tentativa anterior que falhou pode ter deixado arquivos pela metade
        foreach (var leftover in new[] { "whisper-16k.wav", "gravacao.mp3", "gravacao-mono.wav" })
        {
            var path = Path.Combine(workFolder, leftover);
            if (File.Exists(path)) File.Delete(path);
        }

        var (micEnvelope, systemEnvelope, duration) = ComputeEnvelopes(stereoWavPath);
        progress?.Report(0.3);

        var whisperPath = Path.Combine(workFolder, "whisper-16k.wav");
        var timeMap = WriteWhisperInput(stereoWavPath, whisperPath, silenceThreshold / 2);
        progress?.Report(0.6);

        var archivePath = EncodeArchive(stereoWavPath, workFolder);
        progress?.Report(1.0);

        return new ExportedAudio
        {
            ArchivePath = archivePath,
            WhisperWavPath = whisperPath,
            TimeMap = timeMap,
            MicEnvelope = micEnvelope,
            SystemEnvelope = systemEnvelope,
            Duration = duration
        };
    }

    private static (float[] Mic, float[] System, TimeSpan Duration) ComputeEnvelopes(string stereoWavPath)
    {
        using var reader = new WaveFileReader(stereoWavPath);
        var samples = reader.ToSampleProvider();
        int channels = samples.WaveFormat.Channels;
        int window = (int)(samples.WaveFormat.SampleRate * ExportedAudio.EnvelopeWindowSeconds);
        var buffer = new float[window * channels];
        var mic = new List<float>();
        var system = new List<float>();

        int read;
        while ((read = samples.Read(buffer, 0, buffer.Length)) > 0)
        {
            int frames = read / channels;
            double sumL = 0, sumR = 0;
            for (int f = 0; f < frames; f++)
            {
                float l = buffer[f * channels];
                float r = channels > 1 ? buffer[f * channels + 1] : 0f;
                sumL += l * l;
                sumR += r * r;
            }
            mic.Add((float)Math.Sqrt(sumL / Math.Max(1, frames)));
            system.Add((float)Math.Sqrt(sumR / Math.Max(1, frames)));
        }

        return (mic.ToArray(), system.ToArray(), reader.TotalTime);
    }

    /// <summary>Mono 16 kHz para o Whisper, encurtando silêncios longos (ele "alucina" frases em trechos mudos).</summary>
    private static List<KeptSpan> WriteWhisperInput(string stereoWavPath, string outputPath, double silenceThreshold)
    {
        using var reader = new WaveFileReader(stereoWavPath);
        ISampleProvider mono = new MonoMixSampleProvider(reader.ToSampleProvider());
        mono = new WdlResamplingSampleProvider(mono, WhisperSampleRate);

        const int window = WhisperSampleRate / 10;
        var buffer = new float[window];
        var timeMap = new List<KeptSpan>();
        double sourceSeconds = 0, outputSeconds = 0, silentRun = 0;
        bool skipping = true;

        using var writer = new WaveFileWriter(outputPath, new WaveFormat(WhisperSampleRate, 16, 1));
        int read;
        while ((read = mono.Read(buffer, 0, buffer.Length)) > 0)
        {
            double seconds = (double)read / WhisperSampleRate;
            bool silent = AudioLevel.ComputeRms(buffer, read) < silenceThreshold;
            silentRun = silent ? silentRun + seconds : 0;

            bool keep = !silent || silentRun <= KeepSilenceSeconds;
            if (keep)
            {
                if (skipping)
                {
                    timeMap.Add(new KeptSpan(outputSeconds, sourceSeconds));
                    skipping = false;
                }
                writer.WriteSamples(buffer, 0, read);
                outputSeconds += seconds;
            }
            else
            {
                skipping = true;
            }

            sourceSeconds += seconds;
        }

        if (timeMap.Count == 0) timeMap.Add(new KeptSpan(0, 0));
        return timeMap;
    }

    /// <summary>MP3 mono (as duas vozes nos dois lados) pelo codificador do próprio Windows; sem ele, WAV.</summary>
    private static string EncodeArchive(string stereoWavPath, string workFolder)
    {
        var mp3Path = Path.Combine(workFolder, "gravacao.mp3");
        try
        {
            MediaFoundationApi.Startup();
            using var reader = new WaveFileReader(stereoWavPath);
            var mono = new VolumeSampleProvider(new MonoMixSampleProvider(reader.ToSampleProvider())) { Volume = 1.6f };
            MediaFoundationEncoder.EncodeToMp3(new SampleToWaveProvider16(mono), mp3Path, 96000);
            return mp3Path;
        }
        catch (Exception)
        {
            // Windows "N" sem o Media Feature Pack não tem codificador de MP3
            if (File.Exists(mp3Path)) File.Delete(mp3Path);

            var wavPath = Path.Combine(workFolder, "gravacao-mono.wav");
            using var reader = new WaveFileReader(stereoWavPath);
            var mono = new VolumeSampleProvider(new MonoMixSampleProvider(reader.ToSampleProvider())) { Volume = 1.6f };
            WaveFileWriter.CreateWaveFile16(wavPath, mono);
            return wavPath;
        }
    }
}
