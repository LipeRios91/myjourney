using System.Collections.ObjectModel;
using System.ComponentModel;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Reflection;
using System.Runtime.CompilerServices;
using System.Windows;
using System.Windows.Media.Animation;
using System.Windows.Threading;
using MicRecorder.Audio;
using MicRecorder.Meetings;
using MicRecorder.Settings;
using MicRecorder.Tray;
using NAudio.CoreAudioApi;
using Ui = Wpf.Ui.Controls;

namespace MicRecorder;

public sealed class MeetingListItem : INotifyPropertyChanged
{
    private string _title = "";
    private string _detail = "";
    private double _progress;
    private Visibility _progressVisibility = Visibility.Collapsed;
    private Ui.SymbolRegular _symbol = Ui.SymbolRegular.DocumentText24;

    public MeetingSession? Session { get; set; }
    public MeetingHistoryEntry? Entry { get; set; }

    public string Title { get => _title; set => Set(ref _title, value); }
    public string Detail { get => _detail; set => Set(ref _detail, value); }
    public double Progress { get => _progress; set => Set(ref _progress, value); }
    public Visibility ProgressVisibility { get => _progressVisibility; set => Set(ref _progressVisibility, value); }
    public Ui.SymbolRegular Symbol { get => _symbol; set => Set(ref _symbol, value); }

    public event PropertyChangedEventHandler? PropertyChanged;

    private void Set<T>(ref T field, T value, [CallerMemberName] string? name = null)
    {
        if (EqualityComparer<T>.Default.Equals(field, value)) return;
        field = value;
        PropertyChanged?.Invoke(this, new PropertyChangedEventArgs(name));
    }
}

public partial class MainWindow : Ui.FluentWindow
{
    private static readonly string TestRecordingPath = Path.Combine(MeetingStore.AppDataRoot, "teste.wav");
    private static readonly TimeSpan MinimumMeeting = TimeSpan.FromSeconds(2);
    private const int TestSeconds = 5;

    private const string IdleHint = "Quando você começar a falar, eu pergunto se quer gravar.";
    private const string WaitingHint = "Gravando tudo o que você fala e ouve.";

    private readonly AppSettings _settings = AppSettings.Current;
    private readonly VoiceActivityMonitor _voiceMonitor = new();
    private readonly MeetingProcessor _processor = new();
    private readonly ObservableCollection<MeetingListItem> _meetings = new();
    private readonly Dictionary<string, SaveMeetingWindow> _openSaveWindows = new();
    private readonly DispatcherTimer _elapsedTimer = new() { Interval = TimeSpan.FromSeconds(1) };
    private readonly DispatcherTimer _testCountdown = new() { Interval = TimeSpan.FromSeconds(1) };

    private List<AudioDeviceInfo> _micDevices = new();
    private List<AudioDeviceInfo> _systemDevices = new();
    private DualSourceRecorder? _recorder;
    private MeetingSession? _currentSession;
    private bool _autoStopped;
    private VoiceDetectedWindow? _voicePrompt;
    private DateTime? _voiceSnoozeUntilUtc;
    private bool _reallyExit;
    private bool _hiddenBalloonShown;

    private DualSourceRecorder? _testRecorder;
    private NAudio.Wave.WaveOutEvent? _testPlayer;
    private NAudio.Wave.AudioFileReader? _testReader;
    private int _testSecondsLeft;

    public event EventHandler<bool>? RecordingStateChanged;

    public TrayIconManager? Tray { get; set; }

    public MainWindow()
    {
        // lidos antes: o InitializeComponent aplica os valores padrão do XAML e dispara ValueChanged
        var savedThreshold = _settings.SilenceThreshold;
        var savedGain = _settings.MicGain;
        var savedAutoStop = _settings.AutoStopMinutes;

        InitializeComponent();

        ThresholdSlider.Value = savedThreshold;
        GainSlider.Value = savedGain;
        AutoStopSlider.Value = savedAutoStop;
        QualityComboBox.SelectedIndex = (int)_settings.Quality;
        UpdateSliderLabels();
        UpdateFolderTexts();
        UpdateApiKeyStatus();

        MeetingsList.ItemsSource = _meetings;
        _processor.Progress += OnProcessorProgress;
        _processor.Completed += OnProcessorCompleted;
        _processor.Failed += OnProcessorFailed;
        LoadMeetings();

        var version = Assembly.GetEntryAssembly()?.GetName().Version;
        FooterText.Text = $"Versão {version?.Major}.{version?.Minor}.{version?.Build}";

        _elapsedTimer.Tick += (_, _) => UpdateElapsed();
        _testCountdown.Tick += OnTestCountdownTick;

        // conecta os eventos do monitor antes de carregar dispositivos, já que selecionar
        // um microfone abaixo pode disparar o início do monitor de voz imediatamente
        _voiceMonitor.Gain = _settings.MicGain;
        _voiceMonitor.VoiceDetected += OnVoiceDetected;
        _voiceMonitor.ErrorOccurred += (_, ex) => Dispatcher.Invoke(() => ShowProblem($"O monitor de voz parou: {ex.Message}"));

        LoadDevices();

        StartVoiceMonitorIfIdle();
        ApplyRecordingVisualState(false);
    }

    // ---------- Dispositivos ----------

    private void LoadDevices()
    {
        var previousMic = (MicDeviceComboBox.SelectedItem as AudioDeviceInfo)?.Id ?? _settings.MicDeviceId;
        var previousSystem = (SystemDeviceComboBox.SelectedItem as AudioDeviceInfo)?.Id ?? _settings.SystemDeviceId;

        _micDevices = AudioDeviceInfo.List(DataFlow.Capture);
        _systemDevices = AudioDeviceInfo.List(DataFlow.Render);

        MicDeviceComboBox.ItemsSource = _micDevices;
        SystemDeviceComboBox.ItemsSource = _systemDevices;

        var defaultMic = AudioDeviceInfo.GetDefault(DataFlow.Capture);
        var defaultSystem = AudioDeviceInfo.GetDefault(DataFlow.Render);

        MicDeviceComboBox.SelectedItem = _micDevices.FirstOrDefault(d => d.Id == previousMic)
            ?? _micDevices.FirstOrDefault(d => d.Id == defaultMic?.ID)
            ?? _micDevices.FirstOrDefault();

        SystemDeviceComboBox.SelectedItem = _systemDevices.FirstOrDefault(d => d.Id == previousSystem)
            ?? _systemDevices.FirstOrDefault(d => d.Id == defaultSystem?.ID)
            ?? _systemDevices.FirstOrDefault();

        if (_micDevices.Count == 0)
        {
            ShowProblem("Nenhum microfone encontrado. Conecte um e clique em Atualizar dispositivos.", Ui.InfoBarSeverity.Warning);
        }
        else if (_systemDevices.Count == 0)
        {
            ShowProblem("Nenhuma saída de som encontrada. Conecte fones ou alto-falantes e clique em Atualizar dispositivos.", Ui.InfoBarSeverity.Warning);
        }
    }

    private void RefreshDevicesButton_Click(object sender, RoutedEventArgs e)
    {
        if (_recorder is not null || _testRecorder is not null) return;

        ErrorInfoBar.IsOpen = false;

        var wasMonitoring = _voiceMonitor.IsRunning;
        if (wasMonitoring) _voiceMonitor.Stop();

        LoadDevices();

        if (wasMonitoring) StartVoiceMonitorIfIdle();
    }

    private void MicDeviceComboBox_SelectionChanged(object sender, System.Windows.Controls.SelectionChangedEventArgs e)
    {
        if (MicDeviceComboBox.SelectedItem is not AudioDeviceInfo selected) return;

        _settings.MicDeviceId = selected.Id;
        _settings.Save();

        if (_recorder is null && _testRecorder is null)
        {
            _voiceMonitor.Stop();
            StartVoiceMonitorIfIdle();
        }
    }

    private void SystemDeviceComboBox_SelectionChanged(object sender, System.Windows.Controls.SelectionChangedEventArgs e)
    {
        if (SystemDeviceComboBox.SelectedItem is not AudioDeviceInfo selected) return;

        _settings.SystemDeviceId = selected.Id;
        _settings.Save();
    }

    // ---------- Ajustes ----------

    private void GainSlider_ValueChanged(object sender, RoutedPropertyChangedEventArgs<double> e)
    {
        _settings.MicGain = e.NewValue;
        _voiceMonitor.Gain = e.NewValue;
        if (_recorder is not null) _recorder.MicGain = (float)e.NewValue;
        if (_testRecorder is not null) _testRecorder.MicGain = (float)e.NewValue;
        UpdateSliderLabels();
    }

    private void ThresholdSlider_ValueChanged(object sender, RoutedPropertyChangedEventArgs<double> e)
    {
        _voiceMonitor.Threshold = e.NewValue;
        UpdateSliderLabels();
    }

    private void AutoStopSlider_ValueChanged(object sender, RoutedPropertyChangedEventArgs<double> e) => UpdateSliderLabels();

    private void UpdateSliderLabels()
    {
        // os sliders disparam ValueChanged durante o InitializeComponent, antes de todos os rótulos existirem
        if (GainValueText is null || ThresholdValueText is null || AutoStopValueText is null
            || GainSlider is null || ThresholdSlider is null || AutoStopSlider is null) return;

        GainValueText.Text = $"{Math.Round(GainSlider.Value * 100)}%";
        ThresholdValueText.Text = ThresholdSlider.Value.ToString("0.000", CultureInfo.CurrentCulture);
        AutoStopValueText.Text = AutoStopSlider.Value < 1 ? "Nunca" : $"{AutoStopSlider.Value:0} min de silêncio";
    }

    private void SaveSliderSettings()
    {
        _settings.SilenceThreshold = ThresholdSlider.Value;
        _settings.MicGain = GainSlider.Value;
        _settings.AutoStopMinutes = AutoStopSlider.Value;
        _settings.Save();
    }

    private void QualityComboBox_SelectionChanged(object sender, System.Windows.Controls.SelectionChangedEventArgs e)
    {
        if (QualityComboBox.SelectedItem is System.Windows.Controls.ComboBoxItem { Tag: string tag }
            && Enum.TryParse<TranscriptionQuality>(tag, out var quality))
        {
            _settings.Quality = quality;
            _settings.Save();
        }
    }

    private void UpdateApiKeyStatus()
    {
        var hasKey = _settings.GetApiKey() is not null;
        ApiKeyStatusText.Text = hasKey
            ? "Chave configurada. Cada reunião salva ganha resumo, insights, pendências e ações."
            : "Falta a chave da API: sem ela as reuniões são salvas só com a transcrição.";
        ApiKeyExpander.IsExpanded = !hasKey;
    }

    private void SaveApiKeyButton_Click(object sender, RoutedEventArgs e)
    {
        _settings.SetApiKey(ApiKeyBox.Password);
        ApiKeyBox.Password = "";
        UpdateApiKeyStatus();
    }

    private async void TestApiKeyButton_Click(object sender, RoutedEventArgs e)
    {
        if (!string.IsNullOrWhiteSpace(ApiKeyBox.Password))
        {
            _settings.SetApiKey(ApiKeyBox.Password);
            ApiKeyBox.Password = "";
        }

        TestApiKeyButton.IsEnabled = false;
        ApiKeyStatusText.Text = "Testando a chave…";
        try
        {
            await ClaudeSummarizer.TestKeyAsync();
            UpdateApiKeyStatus();
            ApiKeyStatusText.Text = "Chave funcionando. Cada reunião salva ganha resumo, insights, pendências e ações.";
        }
        catch (SummaryUnavailableException ex)
        {
            UpdateApiKeyStatus();
            ShowProblem(ex.Message);
        }
        catch (Exception ex)
        {
            UpdateApiKeyStatus();
            ShowProblem($"Não foi possível testar a chave: {ex.Message}");
        }
        finally
        {
            TestApiKeyButton.IsEnabled = true;
        }
    }

    private void UpdateFolderTexts()
    {
        InternalFolderText.Text = _settings.InternalMeetingsFolder;
        ProjectsFolderText.Text = _settings.ProjectsFolder;
    }

    private void ChangeInternalFolderButton_Click(object sender, RoutedEventArgs e)
    {
        if (PickFolder("Pasta das reuniões internas", _settings.InternalMeetingsFolder) is { } folder)
        {
            _settings.InternalMeetingsFolder = folder;
            _settings.Save();
            UpdateFolderTexts();
        }
    }

    private void ChangeProjectsFolderButton_Click(object sender, RoutedEventArgs e)
    {
        if (PickFolder("Pasta onde ficam as pastas dos projetos", _settings.ProjectsFolder) is { } folder)
        {
            _settings.ProjectsFolder = folder;
            _settings.Save();
            UpdateFolderTexts();
        }
    }

    private string? PickFolder(string title, string current)
    {
        var dialog = new Microsoft.Win32.OpenFolderDialog { Title = title };
        if (Directory.Exists(current)) dialog.InitialDirectory = current;
        return dialog.ShowDialog(this) == true ? dialog.FolderName : null;
    }

    // ---------- Gravação ----------

    private void StartStopButton_Click(object sender, RoutedEventArgs e) => ToggleRecording();

    public void ToggleRecording()
    {
        if (_recorder?.IsRecording == true)
        {
            StopRecording();
        }
        else
        {
            StartRecording();
        }
    }

    private void StartRecording()
    {
        if (_testRecorder is not null || _testPlayer is not null)
        {
            ShowProblem("Espere o teste de gravação terminar.", Ui.InfoBarSeverity.Warning);
            return;
        }

        if (MicDeviceComboBox.SelectedItem is not AudioDeviceInfo mic)
        {
            ShowProblem("Escolha um microfone antes de gravar.", Ui.InfoBarSeverity.Warning);
            ShowFromTray();
            return;
        }

        if (SystemDeviceComboBox.SelectedItem is not AudioDeviceInfo system)
        {
            ShowProblem("Escolha uma saída de som antes de gravar.", Ui.InfoBarSeverity.Warning);
            ShowFromTray();
            return;
        }

        ErrorInfoBar.IsOpen = false;
        _voiceMonitor.Stop();
        CloseVoicePrompt();
        SaveSliderSettings();

        var session = MeetingStore.CreateSession();
        var recorder = new DualSourceRecorder(new RecorderSettings
        {
            OutputPath = session.AudioPath,
            SilenceThreshold = ThresholdSlider.Value,
            AutoStopAfterSilence = AutoStopSlider.Value >= 1 ? TimeSpan.FromMinutes(AutoStopSlider.Value) : null
        })
        {
            MicGain = (float)GainSlider.Value
        };

        recorder.MicLevelChanged += OnMicLevelChanged;
        recorder.SystemLevelChanged += OnSystemLevelChanged;
        recorder.LongSilenceDetected += OnLongSilenceDetected;
        recorder.ErrorOccurred += OnRecorderError;
        recorder.Stopped += OnRecorderStopped;

        try
        {
            recorder.Start(mic.Device, system.Device);
        }
        catch (Exception ex)
        {
            ShowProblem($"Não foi possível começar a gravar: {ex.Message}");
            recorder.Dispose();
            MeetingStore.DeleteWorkFolder(session);
            StartVoiceMonitorIfIdle();
            return;
        }

        _recorder = recorder;
        _currentSession = session;
        _autoStopped = false;
        _elapsedTimer.Start();
        ApplyRecordingVisualState(true);
        RecordingStateChanged?.Invoke(this, true);
    }

    private void StopRecording()
    {
        _recorder?.Stop();
        StartStopButton.IsEnabled = false;
        StatusText.Text = "Finalizando a gravação…";
    }

    private void OnLongSilenceDetected(object? sender, EventArgs e)
    {
        Dispatcher.BeginInvoke(() =>
        {
            if (_recorder?.IsRecording != true) return;
            _autoStopped = true;
            StopRecording();
        });
    }

    private void OnRecorderStopped(object? sender, EventArgs e)
    {
        Dispatcher.Invoke(() =>
        {
            var recorded = _recorder?.Recorded ?? TimeSpan.Zero;
            if (_recorder is not null)
            {
                _recorder.MicLevelChanged -= OnMicLevelChanged;
                _recorder.SystemLevelChanged -= OnSystemLevelChanged;
                _recorder.LongSilenceDetected -= OnLongSilenceDetected;
                _recorder.ErrorOccurred -= OnRecorderError;
                _recorder.Stopped -= OnRecorderStopped;
                _recorder.Dispose();
                _recorder = null;
            }

            _elapsedTimer.Stop();
            StartStopButton.IsEnabled = true;
            MicLevelBar.Value = 0;
            SystemLevelBar.Value = 0;

            var session = _currentSession;
            _currentSession = null;

            StartVoiceMonitorIfIdle();
            ApplyRecordingVisualState(false);
            RecordingStateChanged?.Invoke(this, false);

            if (session is null) return;

            if (recorded < MinimumMeeting)
            {
                MeetingStore.DeleteWorkFolder(session);
                StatusText.Text = "Gravação muito curta, descartada.";
                return;
            }

            session.EndedAt = DateTime.Now;
            session.DurationSeconds = recorded.TotalSeconds;
            session.Status = MeetingStatus.AwaitingClassification;
            session.Save();

            _meetings.Insert(0, ItemFor(session));
            UpdateMeetingsEmptyState();

            if (_autoStopped)
            {
                Tray?.ShowBalloon("Reunião encerrada", $"Ficou {AutoStopSlider.Value:0} min em silêncio, então a gravação foi finalizada.");
            }

            OpenSaveWindow(session);
        });
    }

    private void UpdateElapsed()
    {
        if (_recorder is null) return;
        StatusTitle.Text = $"Gravando · {FormatClock(_recorder.Recorded)}";
    }

    private void ApplyRecordingVisualState(bool recording)
    {
        MicDeviceComboBox.IsEnabled = !recording;
        SystemDeviceComboBox.IsEnabled = !recording;
        RefreshDevicesButton.IsEnabled = !recording;
        ThresholdSlider.IsEnabled = !recording;
        AutoStopSlider.IsEnabled = !recording;
        TestRecordButton.IsEnabled = !recording;

        StartStopButton.Content = recording ? "Parar" : "Gravar";
        StartStopButton.Appearance = recording ? Ui.ControlAppearance.Danger : Ui.ControlAppearance.Primary;
        StartStopButton.Icon = new Ui.SymbolIcon { Symbol = recording ? Ui.SymbolRegular.RecordStop24 : Ui.SymbolRegular.Record24 };

        StatusTitle.Text = recording ? "Gravando · 00:00" : "Pronto para gravar";
        StatusText.Text = recording ? WaitingHint : (_voiceMonitor.IsRunning ? IdleHint : "Clique em Gravar para começar.");
        StatusIcon.Filled = recording;
        StatusBadge.SetResourceReference(
            System.Windows.Controls.Border.BackgroundProperty,
            recording ? "SystemFillColorCriticalBrush" : "ControlFillColorSecondaryBrush");

        SetPulse(recording);
    }

    private void SetPulse(bool on)
    {
        if (!on)
        {
            StatusPulse.BeginAnimation(UIElement.OpacityProperty, null);
            StatusPulseScale.BeginAnimation(System.Windows.Media.ScaleTransform.ScaleXProperty, null);
            StatusPulseScale.BeginAnimation(System.Windows.Media.ScaleTransform.ScaleYProperty, null);
            StatusPulse.Opacity = 0;
            return;
        }

        var duration = TimeSpan.FromSeconds(1.6);
        var fade = new DoubleAnimation(0.45, 0, duration) { RepeatBehavior = RepeatBehavior.Forever };
        var grow = new DoubleAnimation(1, 1.5, duration)
        {
            RepeatBehavior = RepeatBehavior.Forever,
            EasingFunction = new QuadraticEase { EasingMode = EasingMode.EaseOut }
        };

        StatusPulse.BeginAnimation(UIElement.OpacityProperty, fade);
        StatusPulseScale.BeginAnimation(System.Windows.Media.ScaleTransform.ScaleXProperty, grow);
        StatusPulseScale.BeginAnimation(System.Windows.Media.ScaleTransform.ScaleYProperty, grow);
    }

    private void OnMicLevelChanged(object? sender, float level) => Dispatcher.BeginInvoke(() => MicLevelBar.Value = level);

    private void OnSystemLevelChanged(object? sender, float level) => Dispatcher.BeginInvoke(() => SystemLevelBar.Value = level);

    private void OnRecorderError(object? sender, Exception ex) => Dispatcher.BeginInvoke(() => ShowProblem(ex.Message));

    private void ShowProblem(string message, Ui.InfoBarSeverity severity = Ui.InfoBarSeverity.Error)
    {
        ErrorInfoBar.Title = severity == Ui.InfoBarSeverity.Error ? "Algo deu errado" : "Atenção";
        ErrorInfoBar.Severity = severity;
        ErrorInfoBar.Message = message;
        ErrorInfoBar.IsOpen = true;
    }

    // ---------- Fim da reunião e processamento ----------

    private void OpenSaveWindow(MeetingSession session)
    {
        if (_openSaveWindows.TryGetValue(session.Id, out var open))
        {
            open.Activate();
            return;
        }

        var window = new SaveMeetingWindow(session);
        _openSaveWindows[session.Id] = window;
        window.Decided += (_, result) =>
        {
            _openSaveWindows.Remove(session.Id);
            var item = FindItem(session.Id);

            switch (result.Decision)
            {
                case SaveDecision.Save:
                    session.Kind = result.Kind;
                    session.ProjectName = result.ProjectName;
                    session.TargetFolder = result.TargetFolder;
                    session.Title = result.Title;
                    _processor.Enqueue(session);
                    if (item is not null) Describe(item, session);
                    break;

                case SaveDecision.Discard:
                    MeetingStore.DeleteWorkFolder(session);
                    if (item is not null) _meetings.Remove(item);
                    UpdateMeetingsEmptyState();
                    break;

                case SaveDecision.Later:
                    if (item is not null) Describe(item, session);
                    break;
            }
        };
        window.Show();
        window.Activate();
    }

    private void LoadMeetings()
    {
        foreach (var session in MeetingStore.LoadUnfinished())
        {
            if (session.Status == MeetingStatus.Recording)
            {
                // o app fechou no meio da gravação: o WAV continua válido até o último flush
                session.Status = MeetingStatus.AwaitingClassification;
                session.EndedAt ??= File.GetLastWriteTime(session.AudioPath);
                session.DurationSeconds = WavDurationSeconds(session.AudioPath);
                session.Save();
            }

            _meetings.Add(ItemFor(session));

            if (session.Status is MeetingStatus.Queued or MeetingStatus.Processing)
            {
                _processor.Enqueue(session);
            }
        }

        foreach (var entry in MeetingStore.LoadHistory())
        {
            _meetings.Add(ItemFor(entry));
        }

        UpdateMeetingsEmptyState();
    }

    private static double WavDurationSeconds(string path)
    {
        try
        {
            using var reader = new NAudio.Wave.WaveFileReader(path);
            return reader.TotalTime.TotalSeconds;
        }
        catch (Exception)
        {
            return 0;
        }
    }

    private MeetingListItem? FindItem(string sessionId) =>
        _meetings.FirstOrDefault(i => i.Session?.Id == sessionId);

    private static MeetingListItem ItemFor(MeetingSession session)
    {
        var item = new MeetingListItem { Session = session };
        Describe(item, session);
        return item;
    }

    private static MeetingListItem ItemFor(MeetingHistoryEntry entry)
    {
        var where = entry.Kind == MeetingKind.Projeto && !string.IsNullOrEmpty(entry.ProjectName) ? $"Projeto {entry.ProjectName}" : "Interna";
        return new MeetingListItem
        {
            Entry = entry,
            Title = entry.Title,
            Detail = $"{When(entry.StartedAt)} · {FormatMinutes(entry.DurationSeconds)} · {where}" + (entry.Warning is null ? "" : $" · {entry.Warning}"),
            Symbol = entry.Warning is null ? Ui.SymbolRegular.CheckmarkCircle24 : Ui.SymbolRegular.Warning24
        };
    }

    private static void Describe(MeetingListItem item, MeetingSession session)
    {
        item.Title = string.IsNullOrWhiteSpace(session.Title) ? "Reunião" : session.Title;
        var prefix = $"{When(session.StartedAt)} · {FormatMinutes(session.DurationSeconds)}";

        (item.Detail, item.Symbol, item.ProgressVisibility) = session.Status switch
        {
            MeetingStatus.AwaitingClassification => ($"{prefix} · Clique duas vezes para escolher onde salvar", Ui.SymbolRegular.Edit24, Visibility.Collapsed),
            MeetingStatus.Queued => ($"{prefix} · Na fila para transcrever", Ui.SymbolRegular.Hourglass24, Visibility.Visible),
            MeetingStatus.Processing => ($"{prefix} · Processando…", Ui.SymbolRegular.Hourglass24, Visibility.Visible),
            MeetingStatus.Failed => ($"{prefix} · Falhou: {session.Error} Clique duas vezes para tentar de novo.", Ui.SymbolRegular.ErrorCircle24, Visibility.Collapsed),
            _ => (prefix, Ui.SymbolRegular.DocumentText24, Visibility.Collapsed)
        };

        if (session.Status == MeetingStatus.Queued) item.Progress = 0;
    }

    private void OnProcessorProgress(object? sender, MeetingProgress progress)
    {
        Dispatcher.BeginInvoke(() =>
        {
            if (FindItem(progress.Session.Id) is not { } item) return;
            item.Detail = $"{When(progress.Session.StartedAt)} · {FormatMinutes(progress.Session.DurationSeconds)} · {progress.Stage}";
            item.Progress = progress.Fraction;
            item.ProgressVisibility = Visibility.Visible;
            item.Symbol = Ui.SymbolRegular.Hourglass24;
        });
    }

    private void OnProcessorCompleted(object? sender, MeetingSession session)
    {
        Dispatcher.BeginInvoke(() =>
        {
            var history = MeetingStore.LoadHistory().FirstOrDefault(h => h.ResultFolder == session.ResultFolder);
            if (FindItem(session.Id) is { } item && history is not null)
            {
                var index = _meetings.IndexOf(item);
                _meetings[index] = ItemFor(history);
            }

            Tray?.ShowBalloon(
                "Reunião salva",
                session.Warning ?? $"\"{session.Title}\" foi salva com resumo e transcrição em {session.ResultFolder}.");
        });
    }

    private void OnProcessorFailed(object? sender, MeetingSession session)
    {
        Dispatcher.BeginInvoke(() =>
        {
            if (FindItem(session.Id) is { } item) Describe(item, session);
            Tray?.ShowBalloon("Não foi possível processar a reunião", session.Error ?? "Abra o Mic Recorder para ver o motivo.");
        });
    }

    private void MeetingsList_MouseDoubleClick(object sender, System.Windows.Input.MouseButtonEventArgs e)
    {
        if (MeetingsList.SelectedItem is not MeetingListItem item) return;

        if (item.Session is { } session)
        {
            if (session.Status is MeetingStatus.AwaitingClassification or MeetingStatus.Failed)
            {
                OpenSaveWindow(session);
            }
            return;
        }

        if (item.Entry is { } entry)
        {
            try
            {
                if (entry.ResultDocument is { } document && File.Exists(document))
                {
                    Process.Start("explorer.exe", $"/select,\"{document}\"");
                }
                else if (Directory.Exists(entry.ResultFolder))
                {
                    Process.Start(new ProcessStartInfo { FileName = entry.ResultFolder, UseShellExecute = true });
                }
                else
                {
                    ShowProblem($"A pasta desta reunião não existe mais: {entry.ResultFolder}", Ui.InfoBarSeverity.Warning);
                }
            }
            catch (Exception ex)
            {
                ShowProblem($"Não foi possível abrir a pasta: {ex.Message}");
            }
        }
    }

    private void UpdateMeetingsEmptyState()
    {
        var hasItems = _meetings.Count > 0;
        MeetingsList.Visibility = hasItems ? Visibility.Visible : Visibility.Collapsed;
        EmptyMeetingsText.Visibility = hasItems ? Visibility.Collapsed : Visibility.Visible;
    }

    private static string When(DateTime date)
    {
        var day = date.Date == DateTime.Today ? "Hoje"
            : date.Date == DateTime.Today.AddDays(-1) ? "Ontem"
            : date.ToString("dd/MM/yyyy", CultureInfo.CurrentCulture);
        return $"{day} {date:HH:mm}";
    }

    private static string FormatMinutes(double seconds)
    {
        var duration = TimeSpan.FromSeconds(seconds);
        if (duration.TotalHours >= 1) return $"{(int)duration.TotalHours} h {duration.Minutes} min";
        return $"{Math.Max(1, (int)Math.Round(duration.TotalMinutes))} min";
    }

    private static string FormatClock(TimeSpan time) =>
        time.TotalHours >= 1 ? time.ToString(@"h\:mm\:ss") : time.ToString(@"mm\:ss");

    // ---------- Teste de gravação ----------

    private void TestRecordButton_Click(object sender, RoutedEventArgs e)
    {
        if (_recorder is not null || _testRecorder is not null) return;

        if (MicDeviceComboBox.SelectedItem is not AudioDeviceInfo mic || SystemDeviceComboBox.SelectedItem is not AudioDeviceInfo system)
        {
            ShowProblem("Escolha o microfone e a saída de som antes de testar.", Ui.InfoBarSeverity.Warning);
            return;
        }

        StopTestPlayback();
        _voiceMonitor.Stop();
        CloseVoicePrompt();

        var recorder = new DualSourceRecorder(new RecorderSettings
        {
            OutputPath = TestRecordingPath,
            SilenceThreshold = ThresholdSlider.Value
        })
        {
            MicGain = (float)GainSlider.Value
        };
        recorder.MicLevelChanged += OnMicLevelChanged;
        recorder.SystemLevelChanged += OnSystemLevelChanged;
        recorder.ErrorOccurred += OnRecorderError;
        recorder.Stopped += OnTestRecorderStopped;

        try
        {
            recorder.Start(mic.Device, system.Device);
        }
        catch (Exception ex)
        {
            ShowProblem($"Não foi possível gravar o teste: {ex.Message}");
            recorder.Dispose();
            StartVoiceMonitorIfIdle();
            return;
        }

        _testRecorder = recorder;
        StartStopButton.IsEnabled = false;
        TestRecordButton.IsEnabled = false;
        TestPlayButton.Visibility = Visibility.Collapsed;
        _testSecondsLeft = TestSeconds;
        TestRecordButton.Content = $"Gravando… {_testSecondsLeft}";
        TestHintText.Text = "Fale normalmente e, se quiser, deixe tocar algum som no PC.";
        _testCountdown.Start();
    }

    private void OnTestCountdownTick(object? sender, EventArgs e)
    {
        _testSecondsLeft--;
        if (_testSecondsLeft > 0)
        {
            TestRecordButton.Content = $"Gravando… {_testSecondsLeft}";
            return;
        }

        _testCountdown.Stop();
        TestRecordButton.Content = "Finalizando…";
        _testRecorder?.Stop();
    }

    private void OnTestRecorderStopped(object? sender, EventArgs e)
    {
        Dispatcher.BeginInvoke(() =>
        {
            if (_testRecorder is not null)
            {
                _testRecorder.MicLevelChanged -= OnMicLevelChanged;
                _testRecorder.SystemLevelChanged -= OnSystemLevelChanged;
                _testRecorder.ErrorOccurred -= OnRecorderError;
                _testRecorder.Stopped -= OnTestRecorderStopped;
                _testRecorder.Dispose();
                _testRecorder = null;
            }

            MicLevelBar.Value = 0;
            SystemLevelBar.Value = 0;
            StartStopButton.IsEnabled = true;
            PlayTestRecording();
        });
    }

    private void TestPlayButton_Click(object sender, RoutedEventArgs e) => PlayTestRecording();

    private void PlayTestRecording()
    {
        StopTestPlayback();
        if (!File.Exists(TestRecordingPath))
        {
            OnTestPlaybackFinished();
            return;
        }

        try
        {
            _voiceMonitor.Stop();
            _testReader = new NAudio.Wave.AudioFileReader(TestRecordingPath);
            _testPlayer = new NAudio.Wave.WaveOutEvent();
            _testPlayer.Init(_testReader);
            _testPlayer.PlaybackStopped += OnTestPlayerStopped;
            _testPlayer.Play();

            TestRecordButton.Content = "Tocando…";
            TestRecordButton.IsEnabled = false;
            TestPlayButton.Visibility = Visibility.Collapsed;
        }
        catch (Exception ex)
        {
            ShowProblem($"Não foi possível tocar o teste: {ex.Message}");
            OnTestPlaybackFinished();
        }
    }

    private void OnTestPlayerStopped(object? sender, NAudio.Wave.StoppedEventArgs e) => Dispatcher.BeginInvoke(OnTestPlaybackFinished);

    private void OnTestPlaybackFinished()
    {
        StopTestPlayback();
        TestRecordButton.Content = "Gravar teste";
        TestRecordButton.IsEnabled = _recorder is null;
        TestPlayButton.Visibility = File.Exists(TestRecordingPath) ? Visibility.Visible : Visibility.Collapsed;
        TestHintText.Text = "Sua voz ficou baixa? Aumente a sensibilidade e grave de novo.";
        StartVoiceMonitorIfIdle();
    }

    private void StopTestPlayback()
    {
        var player = _testPlayer;
        _testPlayer = null;
        if (player is not null)
        {
            player.PlaybackStopped -= OnTestPlayerStopped;
            player.Dispose();
        }

        _testReader?.Dispose();
        _testReader = null;
    }

    // ---------- Monitor de voz ----------

    private void StartVoiceMonitorIfIdle()
    {
        if (_recorder is not null || _testRecorder is not null || _testPlayer is not null) return;
        if (_voiceMonitor.IsRunning) return;
        if (MicDeviceComboBox.SelectedItem is not AudioDeviceInfo mic) return;

        try
        {
            _voiceMonitor.Threshold = ThresholdSlider.Value;
            _voiceMonitor.Gain = GainSlider.Value;
            _voiceMonitor.Start(mic.Device);
        }
        catch (Exception ex)
        {
            ShowProblem($"Não foi possível monitorar o microfone: {ex.Message}");
        }
    }

    private void OnVoiceDetected(object? sender, EventArgs e)
    {
        Dispatcher.Invoke(() =>
        {
            if (_recorder is not null || _testRecorder is not null) return;
            if (_voicePrompt is not null) return;
            if (_voiceSnoozeUntilUtc is { } snooze && DateTime.UtcNow < snooze) return;

            _voicePrompt = new VoiceDetectedWindow();
            _voicePrompt.Answered += OnVoicePromptAnswered;
            _voicePrompt.Show();
        });
    }

    private void OnVoicePromptAnswered(object? sender, bool accepted)
    {
        Dispatcher.Invoke(() =>
        {
            _voicePrompt = null;

            if (accepted)
            {
                StartRecording();
            }
            else
            {
                _voiceSnoozeUntilUtc = DateTime.UtcNow.AddMinutes(5);
            }
        });
    }

    private void CloseVoicePrompt()
    {
        if (_voicePrompt is null) return;
        _voicePrompt.Answered -= OnVoicePromptAnswered;
        _voicePrompt.Close();
        _voicePrompt = null;
    }

    // ---------- Janela e ciclo de vida ----------

    public void OpenRecordingsFolder()
    {
        var folder = Directory.Exists(_settings.InternalMeetingsFolder) ? _settings.InternalMeetingsFolder : _settings.ProjectsFolder;
        try
        {
            Directory.CreateDirectory(folder);
            Process.Start(new ProcessStartInfo { FileName = folder, UseShellExecute = true });
        }
        catch (Exception ex)
        {
            ShowFromTray();
            ShowProblem($"Não foi possível abrir {folder}: {ex.Message}");
        }
    }

    public void ShowFromTray()
    {
        Show();
        WindowState = WindowState.Normal;
        Activate();
    }

    public void PrepareForExit()
    {
        _reallyExit = true;
        SaveSliderSettings();
        _voiceMonitor.Stop();
        _voiceMonitor.Dispose();
        CloseVoicePrompt();
        _testCountdown.Stop();
        StopTestPlayback();
        _testRecorder?.Dispose();
        // a reunião em andamento fica com o WAV finalizado e aparece para classificar na próxima abertura
        _recorder?.Dispose();
        foreach (var window in _openSaveWindows.Values.ToList()) window.Close();
        Close();
    }

    protected override void OnClosing(CancelEventArgs e)
    {
        if (!_reallyExit)
        {
            e.Cancel = true;
            Hide();

            if (!_hiddenBalloonShown)
            {
                _hiddenBalloonShown = true;
                Tray?.ShowBalloon("Mic Recorder", "O app continua rodando na bandeja do sistema.");
            }
            return;
        }

        base.OnClosing(e);
    }
}
