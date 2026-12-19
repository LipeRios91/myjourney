using System.IO;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace MicRecorder.Meetings;

public enum MeetingStatus
{
    Recording,
    AwaitingClassification,
    Queued,
    Processing,
    Done,
    Failed
}

public enum MeetingKind
{
    Interna,
    Projeto
}

/// <summary>Uma reunião gravada, do Gravar ao Parar. Persistida em session.json na própria pasta de trabalho.</summary>
public sealed class MeetingSession
{
    public required string Id { get; init; }
    public required DateTime StartedAt { get; init; }
    public DateTime? EndedAt { get; set; }
    public double DurationSeconds { get; set; }
    public MeetingStatus Status { get; set; } = MeetingStatus.Recording;

    public MeetingKind? Kind { get; set; }
    public string? ProjectName { get; set; }
    public string? TargetFolder { get; set; }
    public string? Title { get; set; }

    public string? ResultFolder { get; set; }
    public string? ResultDocument { get; set; }
    public string? Error { get; set; }
    public string? Warning { get; set; }

    [JsonIgnore]
    public string WorkFolder => Path.Combine(MeetingStore.SessionsRoot, Id);

    [JsonIgnore]
    public string AudioPath => Path.Combine(WorkFolder, "gravacao.wav");

    [JsonIgnore]
    public TimeSpan Duration => TimeSpan.FromSeconds(DurationSeconds);

    public void Save()
    {
        Directory.CreateDirectory(WorkFolder);
        File.WriteAllText(Path.Combine(WorkFolder, "session.json"), JsonSerializer.Serialize(this, MeetingStore.JsonOptions));
    }
}

/// <summary>Uma reunião já processada, para a lista de "Reuniões recentes".</summary>
public sealed class MeetingHistoryEntry
{
    public required string Title { get; init; }
    public required DateTime StartedAt { get; init; }
    public double DurationSeconds { get; init; }
    public MeetingKind Kind { get; init; }
    public string? ProjectName { get; init; }
    public required string ResultFolder { get; init; }
    public string? ResultDocument { get; init; }
    public string? Warning { get; init; }
}
