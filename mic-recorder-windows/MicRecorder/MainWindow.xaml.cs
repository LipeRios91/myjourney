using System.Collections.ObjectModel;
using System.ComponentModel;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Reflection;
using System.Windows;
using System.Windows.Media.Animation;
using MicRecorder.Audio;
using MicRecorder.Settings;
using MicRecorder.Tray;
using NAudio.CoreAudioApi;
using Ui = Wpf.Ui.Controls;

namespace MicRecorder;

public sealed record RecordingItem(string FilePath, string Title, string Detail);

public partial class MainWindow : Ui.FluentWindow
{
    private static readonly string OutputFolder = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments),
        "MicRecorder", "Gravacoes");

    private const string IdleHint = "Quando você começar a falar, eu pergunto se quer gravar.";
    private const string WaitingHint = "Aguardando fala ou som…";

    private readonly AppSettings _settings;
    private readonly VoiceActivityMonitor _voiceMonitor = new();
    private readonly ObservableCollection<RecordingItem> _recordings = new();

    private List<AudioDeviceInfo> _micDevices = new();
    private List<AudioDeviceInfo> _systemDevices = new();
    private DualSourceRecorder? _recorder;
    private VoiceDetectedWindow? _voicePrompt;
    private DateTime? _voiceSnoozeUntilUtc;
    private bool _reallyExit;
    private bool _hiddenBalloonShown;

    public event EventHandler<bool>? RecordingStateChanged;

    public TrayIconManager? Tray { get; set; }

    public MainWindow()
    {
        InitializeComponent();

        _settings = AppSettings.Load();
        ThresholdSlider.Value = _settings.SilenceThreshold;
        GapSlider.Value = _settings.SilenceGapSeconds;
        UpdateSliderLabels();

        RecordingsList.ItemsSource = _recordings;
        LoadExistingRecordings();

        var version = Assembly.GetEntryAssembly()?.GetName().Version;
        FooterText.Text = $"Versão {version?.Major}.{version?.Minor}.{version?.Build} · As gravações ficam em {OutputFolder}";

        // conecta os eventos do monitor antes de carregar dispositivos, já que selecionar
        // um microfone abaixo pode disparar o início do monitor de voz imediatamente
        _voiceMonitor.VoiceDetected += OnVoiceDetected;
        _voiceMonitor.ErrorOccurred += (_, ex) => Dispatcher.Invoke(() => ShowProblem($"O monitor de voz parou: {ex.Message}"));

        LoadDevices();

        StartVoiceMonitorIfIdle();
        ApplyRecordingVisualState(false);
    }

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
            ShowProblem("Nenhum microfone encontrado. Conecte um e clique em Atualizar.", Ui.InfoBarSeverity.Warning);
        }
        else if (_systemDevices.Count == 0)
        {
            ShowProblem("Nenhuma saída de som encontrada. Conecte fones ou alto-falantes e clique em Atualizar.", Ui.InfoBarSeverity.Warning);
        }
    }

    private void RefreshDevicesButton_Click(object sender, RoutedEventArgs e)
    {
        if (_recorder?.IsRecording == true) return;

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

        if (_recorder is null)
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

    private void ThresholdSlider_ValueChanged(object sender, RoutedPropertyChangedEventArgs<double> e)
    {
        _voiceMonitor.Threshold = e.NewValue;
        UpdateSliderLabels();
    }

    private void GapSlider_ValueChanged(object sender, RoutedPropertyChangedEventArgs<double> e) => UpdateSliderLabels();

    private void UpdateSliderLabels()
    {
        // os sliders disparam ValueChanged durante o InitializeComponent, antes de todos os rótulos existirem
        if (ThresholdValueText is null || GapValueText is null || ThresholdSlider is null || GapSlider is null) return;

        ThresholdValueText.Text = ThresholdSlider.Value.ToString("0.000", CultureInfo.CurrentCulture);
        GapValueText.Text = $"{GapSlider.Value.ToString("0.0", CultureInfo.CurrentCulture)} s";
    }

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

        var settings = new RecorderSettings
        {
            OutputFolder = OutputFolder,
            SilenceThreshold = ThresholdSlider.Value,
            SilenceGap = TimeSpan.FromSeconds(GapSlider.Value)
        };

        _recorder = new DualSourceRecorder(settings);
        _recorder.MicLevelChanged += OnMicLevelChanged;
        _recorder.SystemLevelChanged += OnSystemLevelChanged;
        _recorder.SegmentStarted += OnSegmentStarted;
        _recorder.SegmentFinished += OnSegmentFinished;
        _recorder.ErrorOccurred += OnRecorderError;
        _recorder.Stopped += OnRecorderStopped;

        try
        {
            _recorder.Start(mic.Device, system.Device);
        }
        catch (Exception ex)
        {
            ShowProblem($"Não foi possível começar a gravar: {ex.Message}");
            _recorder.Dispose();
            _recorder = null;
            StartVoiceMonitorIfIdle();
            return;
        }

        ApplyRecordingVisualState(true);
        RecordingStateChanged?.Invoke(this, true);
    }

    private void StopRecording()
    {
        _recorder?.Stop();
        StartStopButton.IsEnabled = false;
        StatusText.Text = "Finalizando a sessão…";
    }

    private void OnRecorderStopped(object? sender, EventArgs e)
    {
        Dispatcher.Invoke(() =>
        {
            if (_recorder is not null)
            {
                _recorder.MicLevelChanged -= OnMicLevelChanged;
                _recorder.SystemLevelChanged -= OnSystemLevelChanged;
                _recorder.SegmentStarted -= OnSegmentStarted;
                _recorder.SegmentFinished -= OnSegmentFinished;
                _recorder.ErrorOccurred -= OnRecorderError;
                _recorder.Stopped -= OnRecorderStopped;
                _recorder.Dispose();
                _recorder = null;
            }

            StartStopButton.IsEnabled = true;
            MicLevelBar.Value = 0;
            SystemLevelBar.Value = 0;

            StartVoiceMonitorIfIdle();
            ApplyRecordingVisualState(false);
            RecordingStateChanged?.Invoke(this, false);
        });
    }

    private void ApplyRecordingVisualState(bool recording)
    {
        MicDeviceComboBox.IsEnabled = !recording;
        SystemDeviceComboBox.IsEnabled = !recording;
        RefreshDevicesButton.IsEnabled = !recording;
        ThresholdSlider.IsEnabled = !recording;
        GapSlider.IsEnabled = !recording;

        StartStopButton.Content = recording ? "Parar" : "Gravar";
        StartStopButton.Appearance = recording ? Ui.ControlAppearance.Danger : Ui.ControlAppearance.Primary;
        StartStopButton.Icon = new Ui.SymbolIcon { Symbol = recording ? Ui.SymbolRegular.RecordStop24 : Ui.SymbolRegular.Record24 };

        StatusTitle.Text = recording ? "Gravando o seu dia" : "Pronto para gravar";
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

    private void OnMicLevelChanged(object? sender, float level) => Dispatcher.Invoke(() => MicLevelBar.Value = level);

    private void OnSystemLevelChanged(object? sender, float level) => Dispatcher.Invoke(() => SystemLevelBar.Value = level);

    private void OnSegmentStarted(object? sender, string path)
    {
        Dispatcher.Invoke(() => StatusText.Text = $"Sessão em andamento desde {DateTime.Now:HH:mm}");
    }

    private void OnSegmentFinished(object? sender, string path)
    {
        Dispatcher.Invoke(() =>
        {
            _recordings.Insert(0, DescribeRecording(path));
            UpdateRecordingsEmptyState();

            if (_recorder?.IsRecording == true)
            {
                StatusText.Text = WaitingHint;
            }
        });
    }

    private void OnRecorderError(object? sender, Exception ex)
    {
        Dispatcher.Invoke(() => ShowProblem(ex.Message));
    }

    private void ShowProblem(string message, Ui.InfoBarSeverity severity = Ui.InfoBarSeverity.Error)
    {
        ErrorInfoBar.Title = severity == Ui.InfoBarSeverity.Error ? "Algo deu errado" : "Atenção";
        ErrorInfoBar.Severity = severity;
        ErrorInfoBar.Message = message;
        ErrorInfoBar.IsOpen = true;
    }

    private void LoadExistingRecordings()
    {
        if (Directory.Exists(OutputFolder))
        {
            var files = new DirectoryInfo(OutputFolder)
                .GetFiles("sessao_*.wav")
                .OrderByDescending(f => f.Name)
                .Take(50);

            foreach (var file in files)
            {
                _recordings.Add(DescribeRecording(file.FullName));
            }
        }

        UpdateRecordingsEmptyState();
    }

    private void UpdateRecordingsEmptyState()
    {
        var hasItems = _recordings.Count > 0;
        RecordingsList.Visibility = hasItems ? Visibility.Visible : Visibility.Collapsed;
        EmptyRecordingsText.Visibility = hasItems ? Visibility.Collapsed : Visibility.Visible;
    }

    private static RecordingItem DescribeRecording(string path)
    {
        var stamp = Path.GetFileNameWithoutExtension(path).Replace("sessao_", "");
        var title = DateTime.TryParseExact(stamp, "yyyy-MM-dd_HH-mm-ss", CultureInfo.InvariantCulture, DateTimeStyles.None, out var started)
            ? $"{FormatDay(started)} · {started:HH:mm}"
            : Path.GetFileName(path);

        var size = FormatSize(new FileInfo(path).Length);
        string detail;
        try
        {
            using var reader = new NAudio.Wave.WaveFileReader(path);
            detail = $"{FormatDuration(reader.TotalTime)} · {size}";
        }
        catch (Exception)
        {
            // arquivo ainda aberto por outra gravação ou corrompido: mostra só o tamanho
            detail = size;
        }

        return new RecordingItem(path, title, detail);
    }

    private static string FormatDay(DateTime date)
    {
        if (date.Date == DateTime.Today) return "Hoje";
        if (date.Date == DateTime.Today.AddDays(-1)) return "Ontem";
        return date.ToString("dd/MM/yyyy", CultureInfo.CurrentCulture);
    }

    private static string FormatDuration(TimeSpan duration)
    {
        if (duration.TotalMinutes < 1) return $"{Math.Max(1, (int)duration.TotalSeconds)} s";
        if (duration.TotalHours < 1) return $"{(int)duration.TotalMinutes} min {duration.Seconds} s";
        return $"{(int)duration.TotalHours} h {duration.Minutes} min";
    }

    private static string FormatSize(long bytes) =>
        bytes >= 1024 * 1024
            ? $"{(bytes / (1024.0 * 1024.0)).ToString("0.0", CultureInfo.CurrentCulture)} MB"
            : $"{Math.Max(1, bytes / 1024)} KB";

    private void RecordingsList_MouseDoubleClick(object sender, System.Windows.Input.MouseButtonEventArgs e)
    {
        if (RecordingsList.SelectedItem is not RecordingItem item) return;

        try
        {
            Process.Start(new ProcessStartInfo { FileName = item.FilePath, UseShellExecute = true });
        }
        catch (Exception ex)
        {
            ShowProblem($"Não foi possível abrir a gravação: {ex.Message}");
        }
    }

    private void StartVoiceMonitorIfIdle()
    {
        if (_recorder?.IsRecording == true) return;
        if (_voiceMonitor.IsRunning) return;
        if (MicDeviceComboBox.SelectedItem is not AudioDeviceInfo mic) return;

        try
        {
            _voiceMonitor.Threshold = ThresholdSlider.Value;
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
            if (_recorder?.IsRecording == true) return;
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

    private void SaveSliderSettings()
    {
        _settings.SilenceThreshold = ThresholdSlider.Value;
        _settings.SilenceGapSeconds = GapSlider.Value;
        _settings.Save();
    }

    private void OpenFolderButton_Click(object sender, RoutedEventArgs e) => OpenRecordingsFolder();

    public void OpenRecordingsFolder()
    {
        Directory.CreateDirectory(OutputFolder);
        Process.Start(new ProcessStartInfo
        {
            FileName = OutputFolder,
            UseShellExecute = true
        });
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
        _recorder?.Dispose();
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
