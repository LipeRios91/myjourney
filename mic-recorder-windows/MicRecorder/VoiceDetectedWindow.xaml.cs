using System.Windows;
using System.Windows.Media.Animation;
using Ui = Wpf.Ui.Controls;

namespace MicRecorder;

public partial class VoiceDetectedWindow : Ui.FluentWindow
{
    private static readonly TimeSpan AutoCloseAfter = TimeSpan.FromSeconds(20);
    private const double ScreenMargin = 16;
    private const double SlideDistance = 24;

    private bool _answered;

    public event EventHandler<bool>? Answered;

    public VoiceDetectedWindow()
    {
        InitializeComponent();

        // fora da tela até o Loaded saber a altura real (SizeToContent) e posicionar no canto
        Left = SystemParameters.WorkArea.Right - Width - ScreenMargin;
        Top = SystemParameters.WorkArea.Bottom;

        Loaded += OnLoaded;

        // fechada por fora (ex: gravação iniciada pela bandeja): a contagem não pode mais responder nem fechar de novo
        Closed += (_, _) =>
        {
            _answered = true;
            CountdownBar.BeginAnimation(System.Windows.Controls.Primitives.RangeBase.ValueProperty, null);
        };
    }

    private void OnLoaded(object sender, RoutedEventArgs e)
    {
        var finalTop = SystemParameters.WorkArea.Bottom - ActualHeight - ScreenMargin;
        BeginAnimation(TopProperty, new DoubleAnimation(finalTop + SlideDistance, finalTop, TimeSpan.FromMilliseconds(220))
        {
            EasingFunction = new CubicEase { EasingMode = EasingMode.EaseOut }
        });

        var countdown = new DoubleAnimation(1, 0, AutoCloseAfter);
        countdown.Completed += (_, _) => Respond(false);
        CountdownBar.BeginAnimation(System.Windows.Controls.Primitives.RangeBase.ValueProperty, countdown);
    }

    private void AcceptButton_Click(object sender, RoutedEventArgs e) => Respond(true);

    private void DeclineButton_Click(object sender, RoutedEventArgs e) => Respond(false);

    private void Respond(bool accepted)
    {
        if (_answered) return;
        _answered = true;

        CountdownBar.BeginAnimation(System.Windows.Controls.Primitives.RangeBase.ValueProperty, null);
        Answered?.Invoke(this, accepted);
        Close();
    }
}
