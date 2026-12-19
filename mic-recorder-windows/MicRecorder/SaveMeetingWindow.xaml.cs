using System.Globalization;
using System.IO;
using System.Windows;
using MicRecorder.Meetings;
using MicRecorder.Settings;
using Ui = Wpf.Ui.Controls;

namespace MicRecorder;

public enum SaveDecision
{
    Save,
    Discard,
    Later
}

public sealed record SaveMeetingResult(SaveDecision Decision, MeetingKind Kind = MeetingKind.Interna, string? ProjectName = null, string? TargetFolder = null, string? Title = null);

public partial class SaveMeetingWindow : Ui.FluentWindow
{
    private readonly AppSettings _settings = AppSettings.Current;
    private List<string> _projects = new();
    private MeetingKind? _kind;
    private string? _customProjectFolder;
    private bool _decided;

    public event EventHandler<SaveMeetingResult>? Decided;

    public SaveMeetingWindow(MeetingSession session)
    {
        InitializeComponent();

        var culture = CultureInfo.GetCultureInfo("pt-BR");
        var day = session.StartedAt.Date == DateTime.Today ? "Hoje" : session.StartedAt.ToString("dd/MM/yyyy", culture);
        var minutes = Math.Max(1, (int)Math.Round(session.Duration.TotalMinutes));
        DetailText.Text = $"{day} às {session.StartedAt:HH:mm} · {minutes} min de gravação";

        TitleBox.Text = session.Title ?? "";

        if (session.Kind == MeetingKind.Projeto)
        {
            SelectKind(MeetingKind.Projeto);
            if (session.ProjectName is { } previous)
            {
                ProjectList.SelectedItem = _projects.FirstOrDefault(p => p == previous);
            }
        }
        else if (session.Kind == MeetingKind.Interna)
        {
            SelectKind(MeetingKind.Interna);
        }

        UpdateState();

        Closed += (_, _) =>
        {
            if (!_decided) Decided?.Invoke(this, new SaveMeetingResult(SaveDecision.Later));
        };
    }

    private void InternalButton_Click(object sender, RoutedEventArgs e) => SelectKind(MeetingKind.Interna);

    private void ProjectButton_Click(object sender, RoutedEventArgs e) => SelectKind(MeetingKind.Projeto);

    private void SelectKind(MeetingKind kind)
    {
        _kind = kind;
        InternalButton.Appearance = kind == MeetingKind.Interna ? Ui.ControlAppearance.Primary : Ui.ControlAppearance.Secondary;
        ProjectButton.Appearance = kind == MeetingKind.Projeto ? Ui.ControlAppearance.Primary : Ui.ControlAppearance.Secondary;
        ProjectPanel.Visibility = kind == MeetingKind.Projeto ? Visibility.Visible : Visibility.Collapsed;

        if (kind == MeetingKind.Projeto && _projects.Count == 0)
        {
            LoadProjects();
            ProjectSearchBox.Focus();
        }

        UpdateState();
    }

    private void LoadProjects()
    {
        var root = _settings.ProjectsFolder;
        if (Directory.Exists(root))
        {
            _projects = Directory.GetDirectories(root)
                .Select(Path.GetFileName)
                .Where(name => !string.IsNullOrEmpty(name) && !name.StartsWith('.'))
                .Select(name => name!)
                .OrderBy(name => name, StringComparer.CurrentCultureIgnoreCase)
                .ToList();
            ProjectsHint.Text = _projects.Count == 0 ? $"Nenhuma pasta de projeto em {root}" : $"Projetos em {root}";
        }
        else
        {
            _projects = new();
            ProjectsHint.Text = $"Pasta de projetos não encontrada: {root}. Use \"Outra pasta…\" ou altere em Transcrição e resumo.";
        }

        ApplyFilter();
    }

    private void ProjectSearchBox_TextChanged(object sender, System.Windows.Controls.TextChangedEventArgs e) => ApplyFilter();

    private void ApplyFilter()
    {
        var query = ProjectSearchBox.Text?.Trim() ?? "";
        var selected = ProjectList.SelectedItem as string;
        var filtered = query.Length == 0
            ? _projects
            : _projects.Where(p => p.Contains(query, StringComparison.CurrentCultureIgnoreCase)).ToList();

        ProjectList.ItemsSource = filtered;
        if (selected is not null && filtered.Contains(selected))
        {
            ProjectList.SelectedItem = selected;
        }
        else if (filtered.Count == 1)
        {
            ProjectList.SelectedIndex = 0;
        }
    }

    private void ProjectList_SelectionChanged(object sender, System.Windows.Controls.SelectionChangedEventArgs e)
    {
        if (ProjectList.SelectedItem is not null) _customProjectFolder = null;
        UpdateState();
    }

    private void OtherFolderButton_Click(object sender, RoutedEventArgs e)
    {
        var dialog = new Microsoft.Win32.OpenFolderDialog { Title = "Escolha a pasta do projeto" };
        if (Directory.Exists(_settings.ProjectsFolder)) dialog.InitialDirectory = _settings.ProjectsFolder;
        if (dialog.ShowDialog(this) != true) return;

        _customProjectFolder = dialog.FolderName;
        ProjectList.SelectedItem = null;
        UpdateState();
    }

    private (string? Folder, string? ProjectName) ResolveDestination()
    {
        if (_kind == MeetingKind.Interna) return (_settings.InternalMeetingsFolder, null);
        if (_kind != MeetingKind.Projeto) return (null, null);

        if (_customProjectFolder is not null) return (_customProjectFolder, Path.GetFileName(_customProjectFolder.TrimEnd('\\', '/')));
        if (ProjectList.SelectedItem is string project) return (Path.Combine(_settings.ProjectsFolder, project), project);
        return (null, null);
    }

    private void UpdateState()
    {
        if (SaveButton is null || DestinationText is null) return;

        var (folder, _) = ResolveDestination();
        SaveButton.IsEnabled = folder is not null;
        DestinationText.Text = folder is null
            ? (_kind == MeetingKind.Projeto ? "Escolha o projeto." : "Escolha o tipo de reunião.")
            : $"Será salva em {folder}, com o áudio (MP3) e um documento Word com resumo, insights, pendências, ações e a transcrição.";
    }

    private void SaveButton_Click(object sender, RoutedEventArgs e)
    {
        var (folder, project) = ResolveDestination();
        if (folder is null || _kind is null) return;

        var title = string.IsNullOrWhiteSpace(TitleBox.Text) ? null : TitleBox.Text.Trim();
        Finish(new SaveMeetingResult(SaveDecision.Save, _kind.Value, project, folder, title));
    }

    private void LaterButton_Click(object sender, RoutedEventArgs e) => Finish(new SaveMeetingResult(SaveDecision.Later));

    private async void DiscardButton_Click(object sender, RoutedEventArgs e)
    {
        var confirm = new Ui.MessageBox
        {
            Title = "Descartar a gravação?",
            Content = "O áudio desta reunião será apagado e não poderá ser recuperado.",
            PrimaryButtonText = "Descartar",
            PrimaryButtonAppearance = Ui.ControlAppearance.Danger,
            CloseButtonText = "Cancelar"
        };

        var result = await confirm.ShowDialogAsync(true, CancellationToken.None);
        if (result == Ui.MessageBoxResult.Primary)
        {
            Finish(new SaveMeetingResult(SaveDecision.Discard));
        }
    }

    private void Finish(SaveMeetingResult result)
    {
        if (_decided) return;
        _decided = true;
        Decided?.Invoke(this, result);
        Close();
    }
}
