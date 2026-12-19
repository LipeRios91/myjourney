using System.IO;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace MicRecorder.Meetings;

/// <summary>
/// Pastas de trabalho das reuniões em %LocalAppData%\MicRecorder\Sessoes (áudio bruto + estado)
/// e o histórico das já processadas. Nada aqui é apagado antes de o resultado estar salvo no destino.
/// </summary>
public static class MeetingStore
{
    private const int HistoryLimit = 100;

    public static readonly string AppDataRoot = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "MicRecorder");

    public static readonly string SessionsRoot = Path.Combine(AppDataRoot, "Sessoes");

    private static readonly string HistoryPath = Path.Combine(AppDataRoot, "historico.json");
    private static readonly object HistoryLock = new();

    internal static readonly JsonSerializerOptions JsonOptions = new()
    {
        WriteIndented = true,
        Converters = { new JsonStringEnumConverter() }
    };

    public static MeetingSession CreateSession()
    {
        var now = DateTime.Now;
        var session = new MeetingSession
        {
            Id = $"{now:yyyyMMdd-HHmmss}-{Guid.NewGuid().ToString("N")[..6]}",
            StartedAt = now
        };
        session.Save();
        return session;
    }

    /// <summary>Reuniões que ainda não terminaram de ser salvas (inclusive de uma execução anterior que fechou no meio).</summary>
    public static List<MeetingSession> LoadUnfinished()
    {
        var result = new List<MeetingSession>();
        if (!Directory.Exists(SessionsRoot)) return result;

        foreach (var dir in Directory.GetDirectories(SessionsRoot))
        {
            var file = Path.Combine(dir, "session.json");
            if (!File.Exists(file)) continue;

            try
            {
                var session = JsonSerializer.Deserialize<MeetingSession>(File.ReadAllText(file), JsonOptions);
                if (session is null || session.Status == MeetingStatus.Done) continue;
                if (!File.Exists(session.AudioPath)) continue;
                result.Add(session);
            }
            catch (Exception)
            {
                // estado corrompido: deixa a pasta quieta em vez de arriscar apagar áudio
            }
        }

        return result.OrderByDescending(s => s.StartedAt).ToList();
    }

    public static void DeleteWorkFolder(MeetingSession session)
    {
        if (Directory.Exists(session.WorkFolder))
        {
            Directory.Delete(session.WorkFolder, recursive: true);
        }
    }

    public static List<MeetingHistoryEntry> LoadHistory()
    {
        lock (HistoryLock)
        {
            try
            {
                if (File.Exists(HistoryPath))
                {
                    return JsonSerializer.Deserialize<List<MeetingHistoryEntry>>(File.ReadAllText(HistoryPath), JsonOptions) ?? new();
                }
            }
            catch (Exception)
            {
            }
            return new();
        }
    }

    public static void AddToHistory(MeetingHistoryEntry entry)
    {
        lock (HistoryLock)
        {
            var history = LoadHistory();
            history.Insert(0, entry);
            if (history.Count > HistoryLimit) history.RemoveRange(HistoryLimit, history.Count - HistoryLimit);
            Directory.CreateDirectory(AppDataRoot);
            File.WriteAllText(HistoryPath, JsonSerializer.Serialize(history, JsonOptions));
        }
    }
}
