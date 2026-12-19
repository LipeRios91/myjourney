using System.Windows;
using MicRecorder.Settings;
using MicRecorder.Tray;

namespace MicRecorder;

public partial class App : System.Windows.Application
{
    private TrayIconManager? _tray;
    private MainWindow? _mainWindow;

    protected override void OnStartup(StartupEventArgs e)
    {
        base.OnStartup(e);

        var settings = AppSettings.Current;
        // antes de criar a janela: ela já salva o microfone escolhido ao carregar os dispositivos
        var isFirstRun = string.IsNullOrEmpty(settings.MicDeviceId);

        _tray = new TrayIconManager();
        _mainWindow = new MainWindow { Tray = _tray };

        _tray.ToggleRecordingRequested += (_, _) => _mainWindow.ToggleRecording();
        _tray.OpenSettingsRequested += (_, _) => _mainWindow.ShowFromTray();
        _tray.OpenFolderRequested += (_, _) => _mainWindow.OpenRecordingsFolder();
        _tray.ExitRequested += (_, _) => ExitApplication();
        _tray.StartWithWindowsToggled += OnStartWithWindowsToggled;
        _mainWindow.RecordingStateChanged += (_, isRecording) => _tray.SetRecordingState(isRecording);

        _tray.SetStartWithWindows(settings.StartWithWindows);

        if (isFirstRun)
        {
            _mainWindow.ShowFromTray();
        }
        else
        {
            // força a criação do handle da janela (necessário pro ciclo de vida do WPF)
            // sem exibi-la — o app roda direto na bandeja até o usuário pedir para abrir.
            _mainWindow.Show();
            _mainWindow.Hide();
        }
    }

    private void OnStartWithWindowsToggled(object? sender, bool enabled)
    {
        StartupRegistration.SetEnabled(enabled);
        AppSettings.Current.StartWithWindows = enabled;
        AppSettings.Current.Save();
    }

    private void ExitApplication()
    {
        _mainWindow?.PrepareForExit();
        _tray?.Dispose();
        Shutdown();
    }
}
