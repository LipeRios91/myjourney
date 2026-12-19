using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using MicRecorder.Settings;
using Whisper.net;
using Whisper.net.Ggml;
using Whisper.net.LibraryLoader;

namespace MicRecorder.Meetings;

public sealed record TranscriptSegment(TimeSpan Start, TimeSpan End, string? Speaker, string Text);

public sealed class TranscriptionFailedException(string message, Exception? inner = null) : Exception(message, inner);

public static class WhisperTranscriber
{
    private const string NativeResourcePrefix = "whisper-native/";
    private const string NativeRuntimeVersion = "1.9.1";
    private static readonly object NativeLock = new();
    private static bool _nativeReady;

    public static string ModelsFolder => Path.Combine(MeetingStore.AppDataRoot, "modelos");

    public static (GgmlType Type, QuantizationType Quantization, string FileName, int ApproxMegabytes) ModelFor(TranscriptionQuality quality) => quality switch
    {
        TranscriptionQuality.Rapida => (GgmlType.Base, QuantizationType.Q5_1, "ggml-base-q5_1.bin", 60),
        TranscriptionQuality.Equilibrada => (GgmlType.Small, QuantizationType.Q5_1, "ggml-small-q5_1.bin", 190),
        _ => (GgmlType.LargeV3Turbo, QuantizationType.Q5_0, "ggml-large-v3-turbo-q5_0.bin", 550)
    };

    public static async Task<IReadOnlyList<TranscriptSegment>> TranscribeAsync(
        ExportedAudio audio,
        TranscriptionQuality quality,
        string? contextPrompt,
        Action<string, double> reportProgress,
        CancellationToken cancellationToken = default)
    {
        EnsureNativeRuntime();
        var modelPath = await EnsureModelAsync(quality, reportProgress, cancellationToken);

        WhisperFactory factory;
        try
        {
            factory = WhisperFactory.FromPath(modelPath);
        }
        catch (Exception ex)
        {
            throw new TranscriptionFailedException(
                "Não foi possível iniciar o motor de transcrição. Instale o \"Microsoft Visual C++ Redistributable (x64)\" " +
                "em https://aka.ms/vs/17/release/vc_redist.x64.exe e tente de novo. Detalhe: " + ex.Message, ex);
        }

        var rawSegments = new List<SegmentData>();
        var process = Process.GetCurrentProcess();
        var previousPriority = process.PriorityClass;

        try
        {
            // deixa o resto do PC (Teams, navegador) com prioridade enquanto transcreve
            process.PriorityClass = ProcessPriorityClass.BelowNormal;

            using (factory)
            {
                var builder = factory.CreateBuilder()
                    .WithLanguage("pt")
                    .WithThreads(Math.Clamp(Environment.ProcessorCount - 1, 2, 8))
                    .WithProgressHandler(percent => reportProgress("Transcrevendo", percent / 100.0));

                if (!string.IsNullOrWhiteSpace(contextPrompt))
                {
                    builder = builder.WithPrompt(contextPrompt);
                }

                await using var processor = builder.Build();
                await using var stream = File.OpenRead(audio.WhisperWavPath);
                await foreach (var segment in processor.ProcessAsync(stream, cancellationToken))
                {
                    rawSegments.Add(segment);
                }
            }
        }
        finally
        {
            process.PriorityClass = previousPriority;
        }

        return LabelSpeakers(rawSegments, audio);
    }

    /// <summary>
    /// "Você" (microfone) ou "Participantes" (som do computador) conforme o canal que estava mais alto,
    /// cada um comparado com o próprio volume típico. Sem som do computador na reunião (presencial), não rotula.
    /// </summary>
    private static List<TranscriptSegment> LabelSpeakers(List<SegmentData> segments, ExportedAudio audio)
    {
        var micReference = TypicalLevel(audio.MicEnvelope);
        var systemReference = TypicalLevel(audio.SystemEnvelope);
        bool hasRemoteAudio = systemReference > 0 && ActiveFraction(audio.SystemEnvelope, systemReference) > 0.05;

        var result = new List<TranscriptSegment>();
        foreach (var segment in segments)
        {
            var text = segment.Text.Trim();
            if (text.Length == 0) continue;

            var start = audio.ToSourceTime(segment.Start);
            var end = audio.ToSourceTime(segment.End);

            string? speaker = null;
            if (hasRemoteAudio)
            {
                var mic = AverageLevel(audio.MicEnvelope, start, end) / Math.Max(micReference, 1e-6);
                var system = AverageLevel(audio.SystemEnvelope, start, end) / Math.Max(systemReference, 1e-6);
                speaker = mic >= system ? "Você" : "Participantes";
            }

            var last = result.Count > 0 ? result[^1] : null;
            if (last is not null && last.Speaker == speaker && start - last.End < TimeSpan.FromSeconds(2))
            {
                result[^1] = last with { End = end, Text = last.Text + " " + text };
            }
            else
            {
                result.Add(new TranscriptSegment(start, end, speaker, text));
            }
        }

        return result;
    }

    private static double TypicalLevel(float[] envelope)
    {
        var active = envelope.Where(v => v > 0.003f).OrderBy(v => v).ToArray();
        return active.Length == 0 ? 0 : active[active.Length / 2];
    }

    private static double ActiveFraction(float[] envelope, double reference) =>
        envelope.Length == 0 ? 0 : envelope.Count(v => v > reference * 0.5) / (double)envelope.Length;

    private static double AverageLevel(float[] envelope, TimeSpan start, TimeSpan end)
    {
        int from = Math.Clamp((int)(start.TotalSeconds / ExportedAudio.EnvelopeWindowSeconds), 0, envelope.Length);
        int to = Math.Clamp((int)Math.Ceiling(end.TotalSeconds / ExportedAudio.EnvelopeWindowSeconds), from, envelope.Length);
        if (to <= from) return 0;

        double sum = 0;
        for (int i = from; i < to; i++) sum += envelope[i];
        return sum / (to - from);
    }

    public static string FormatTranscript(IEnumerable<TranscriptSegment> segments)
    {
        var builder = new StringBuilder();
        foreach (var s in segments)
        {
            builder.Append('[').Append(FormatTime(s.Start)).Append("] ");
            if (s.Speaker is not null) builder.Append(s.Speaker).Append(": ");
            builder.AppendLine(s.Text);
        }
        return builder.ToString();
    }

    public static string FormatTime(TimeSpan time) =>
        time.TotalHours >= 1 ? time.ToString(@"h\:mm\:ss") : time.ToString(@"mm\:ss");

    private static async Task<string> EnsureModelAsync(TranscriptionQuality quality, Action<string, double> reportProgress, CancellationToken cancellationToken)
    {
        var (type, quantization, fileName, approxMegabytes) = ModelFor(quality);
        Directory.CreateDirectory(ModelsFolder);
        var modelPath = Path.Combine(ModelsFolder, fileName);
        if (File.Exists(modelPath)) return modelPath;

        var partialPath = modelPath + ".part";
        try
        {
            reportProgress("Baixando o modelo de transcrição (só na primeira vez)", 0);
            await using (var source = await WhisperGgmlDownloader.Default.GetGgmlModelAsync(type, quantization, cancellationToken))
            await using (var target = File.Create(partialPath))
            {
                var buffer = new byte[1 << 20];
                long total = 0;
                int read;
                while ((read = await source.ReadAsync(buffer, cancellationToken)) > 0)
                {
                    await target.WriteAsync(buffer.AsMemory(0, read), cancellationToken);
                    total += read;
                    reportProgress(
                        $"Baixando o modelo de transcrição (só na primeira vez) · {total / (1024 * 1024)} de ~{approxMegabytes} MB",
                        Math.Min(0.99, total / (approxMegabytes * 1024.0 * 1024.0)));
                }
            }

            File.Move(partialPath, modelPath, overwrite: true);
            return modelPath;
        }
        catch (OperationCanceledException)
        {
            throw;
        }
        catch (Exception ex)
        {
            if (File.Exists(partialPath)) File.Delete(partialPath);
            throw new TranscriptionFailedException(
                "Não foi possível baixar o modelo de transcrição. Verifique a internet e tente de novo. Detalhe: " + ex.Message, ex);
        }
    }

    /// <summary>
    /// O motor nativo vai embutido no exe (o app é um arquivo único) e é extraído para
    /// %LocalAppData%\MicRecorder\whisper-runtime; o Whisper.net procura em &lt;pasta&gt;\runtimes\win-x64.
    /// </summary>
    private static void EnsureNativeRuntime()
    {
        lock (NativeLock)
        {
            if (_nativeReady) return;

            var root = Path.Combine(MeetingStore.AppDataRoot, "whisper-runtime", NativeRuntimeVersion);
            var platform = OperatingSystem.IsWindows() ? "win" : "linux";
            var architecture = RuntimeInformation.ProcessArchitecture.ToString().ToLowerInvariant();
            var nativeFolder = Path.Combine(root, "runtimes", $"{platform}-{architecture}");
            Directory.CreateDirectory(nativeFolder);

            var assembly = Assembly.GetExecutingAssembly();
            var resources = assembly.GetManifestResourceNames().Where(n => n.StartsWith(NativeResourcePrefix, StringComparison.Ordinal)).ToList();
            if (resources.Count == 0)
            {
                throw new TranscriptionFailedException("O motor de transcrição não veio junto com o app. Baixe a versão mais recente do Mic Recorder.");
            }

            foreach (var resource in resources)
            {
                var target = Path.Combine(nativeFolder, resource[NativeResourcePrefix.Length..]);
                using var source = assembly.GetManifestResourceStream(resource)!;
                if (File.Exists(target) && new FileInfo(target).Length == source.Length) continue;

                using var output = File.Create(target);
                source.CopyTo(output);
            }

            RuntimeOptions.LibraryPath = Path.Combine(root, "whisper.dll");
            RuntimeOptions.RuntimeLibraryOrder = new List<RuntimeLibrary> { RuntimeLibrary.Cpu };
            _nativeReady = true;
        }
    }
}
