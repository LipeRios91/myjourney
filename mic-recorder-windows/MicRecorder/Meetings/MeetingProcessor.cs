using System.IO;
using System.Threading.Channels;
using MicRecorder.Settings;

namespace MicRecorder.Meetings;

public sealed record MeetingProgress(MeetingSession Session, string Stage, double Fraction);

/// <summary>Processa uma reunião por vez em segundo plano: áudio → transcrição → resumo → arquivos no destino.</summary>
public sealed class MeetingProcessor
{
    private readonly Channel<MeetingSession> _queue = Channel.CreateUnbounded<MeetingSession>();

    /// <summary>Disparados fora da thread da interface.</summary>
    public event EventHandler<MeetingProgress>? Progress;
    public event EventHandler<MeetingSession>? Completed;
    public event EventHandler<MeetingSession>? Failed;

    public MeetingProcessor()
    {
        _ = Task.Run(RunAsync);
    }

    public void Enqueue(MeetingSession session)
    {
        session.Status = MeetingStatus.Queued;
        session.Error = null;
        session.Save();
        _queue.Writer.TryWrite(session);
    }

    private async Task RunAsync()
    {
        await foreach (var session in _queue.Reader.ReadAllAsync())
        {
            try
            {
                await ProcessAsync(session);
                Completed?.Invoke(this, session);
            }
            catch (Exception ex)
            {
                session.Status = MeetingStatus.Failed;
                session.Error = ex is TranscriptionFailedException or IOException or UnauthorizedAccessException
                    ? ex.Message
                    : $"Erro inesperado: {ex.Message}";
                session.Save();
                Failed?.Invoke(this, session);
            }
        }
    }

    private async Task ProcessAsync(MeetingSession session)
    {
        var settings = AppSettings.Current;
        session.Status = MeetingStatus.Processing;
        session.Save();

        Report(session, "Preparando o áudio", 0);
        var audio = await Task.Run(() => AudioExporter.Export(
            session.AudioPath, session.WorkFolder, settings.SilenceThreshold,
            new ActionProgress(f => Report(session, "Preparando o áudio", f * 0.1))));

        if (session.DurationSeconds <= 0)
        {
            session.DurationSeconds = audio.Duration.TotalSeconds;
        }

        var segments = await WhisperTranscriber.TranscribeAsync(
            audio,
            settings.Quality,
            BuildWhisperPrompt(session),
            (stage, f) => Report(session, stage, 0.1 + f * 0.75));

        MeetingSummary? summary = null;
        string? summaryProblem = null;
        if (segments.Count == 0)
        {
            summaryProblem = "nenhuma fala foi reconhecida na gravação";
        }
        else
        {
            Report(session, "Gerando o resumo com o Claude", 0.87);
            try
            {
                summary = await ClaudeSummarizer.SummarizeAsync(WhisperTranscriber.FormatTranscript(segments), BuildSummaryContext(session));
            }
            catch (SummaryUnavailableException ex)
            {
                summaryProblem = ex.Message.TrimEnd('.');
            }
            catch (Exception ex)
            {
                summaryProblem = $"erro inesperado ao gerar o resumo ({ex.Message.TrimEnd('.')})";
            }
        }

        Report(session, "Salvando os arquivos", 0.97);
        var title = FirstNonEmpty(session.Title, summary?.Titulo, "Reunião");
        var targetFolder = session.TargetFolder ?? settings.InternalMeetingsFolder;

        string resultFolder;
        try
        {
            Directory.CreateDirectory(targetFolder);
            resultFolder = UniqueFolder(Path.Combine(targetFolder, SafeName($"{session.StartedAt:yyyy-MM-dd HH'h'mm} - {title}")));
            Directory.CreateDirectory(resultFolder);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            throw new IOException($"Não foi possível salvar em \"{targetFolder}\". Clique duas vezes na reunião para escolher outra pasta. Detalhe: {ex.Message}", ex);
        }

        var baseName = SafeName(title);
        var audioFileName = baseName + Path.GetExtension(audio.ArchivePath);
        File.Copy(audio.ArchivePath, Path.Combine(resultFolder, audioFileName), overwrite: true);

        var documentPath = Path.Combine(resultFolder, baseName + ".docx");
        MeetingDocumentWriter.Write(documentPath, session, title, summary, summaryProblem, segments, audioFileName);

        session.Title ??= title;
        session.ResultFolder = resultFolder;
        session.ResultDocument = documentPath;
        session.Warning = summaryProblem is null ? null : $"Salvo sem resumo: {summaryProblem}.";
        session.Status = MeetingStatus.Done;

        MeetingStore.AddToHistory(new MeetingHistoryEntry
        {
            Title = title,
            StartedAt = session.StartedAt,
            DurationSeconds = session.DurationSeconds,
            Kind = session.Kind ?? MeetingKind.Interna,
            ProjectName = session.ProjectName,
            ResultFolder = resultFolder,
            ResultDocument = documentPath,
            Warning = session.Warning
        });

        // só depois de tudo salvo no destino
        MeetingStore.DeleteWorkFolder(session);
    }

    private void Report(MeetingSession session, string stage, double fraction) =>
        Progress?.Invoke(this, new MeetingProgress(session, stage, Math.Clamp(fraction, 0, 1)));

    private static string? BuildWhisperPrompt(MeetingSession session) =>
        session.Kind == MeetingKind.Projeto && !string.IsNullOrWhiteSpace(session.ProjectName)
            ? $"Reunião de trabalho sobre o projeto {session.ProjectName}."
            : "Reunião de trabalho.";

    private static string BuildSummaryContext(MeetingSession session)
    {
        var kind = session.Kind == MeetingKind.Projeto && !string.IsNullOrWhiteSpace(session.ProjectName)
            ? $"Reunião do projeto \"{session.ProjectName}\""
            : "Reunião interna da empresa";
        var title = string.IsNullOrWhiteSpace(session.Title) ? "" : $" Título informado por quem gravou: \"{session.Title}\".";
        return $"{kind}, em {session.StartedAt:dd/MM/yyyy 'às' HH:mm}, com {Math.Max(1, (int)Math.Round(session.Duration.TotalMinutes))} min de gravação.{title}";
    }

    private static string FirstNonEmpty(params string?[] values) =>
        values.FirstOrDefault(v => !string.IsNullOrWhiteSpace(v))!.Trim();

    public static string SafeName(string name)
    {
        // inclui os proibidos no Windows mesmo se o sistema atual aceitar (pastas em rede/OneDrive)
        var invalid = Path.GetInvalidFileNameChars().Concat("<>:\"/\\|?*").ToHashSet();
        var cleaned = new string(name.Select(c => invalid.Contains(c) ? ' ' : c).ToArray());
        cleaned = string.Join(' ', cleaned.Split(' ', StringSplitOptions.RemoveEmptyEntries));
        if (cleaned.Length > 90) cleaned = cleaned[..90];
        cleaned = cleaned.Trim().TrimEnd('.');
        return cleaned.Length == 0 ? "Reunião" : cleaned;
    }

    private static string UniqueFolder(string path)
    {
        if (!Directory.Exists(path)) return path;
        for (int i = 2; ; i++)
        {
            var candidate = $"{path} ({i})";
            if (!Directory.Exists(candidate)) return candidate;
        }
    }

    private sealed class ActionProgress(Action<double> report) : IProgress<double>
    {
        public void Report(double value) => report(value);
    }
}
