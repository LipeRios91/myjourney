using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Drawing.Text;
using System.Runtime.InteropServices;
using System.Windows.Forms;

namespace MicRecorder.Tray;

public sealed class TrayIconManager : IDisposable
{
    private static readonly Color MenuText = Color.FromArgb(242, 242, 242);
    private static readonly Color RecordRed = Color.FromArgb(232, 17, 35);

    private readonly NotifyIcon _notifyIcon;
    private readonly ContextMenuStrip _menu;
    private readonly ToolStripMenuItem _toggleRecordingItem;
    private readonly ToolStripMenuItem _startWithWindowsItem;
    private readonly Icon _idleIcon;
    private readonly Icon _recordingIcon;
    private readonly Bitmap _recordImage;
    private readonly Bitmap _stopImage;

    public event EventHandler? ToggleRecordingRequested;
    public event EventHandler? OpenSettingsRequested;
    public event EventHandler? OpenFolderRequested;
    public event EventHandler? ExitRequested;
    public event EventHandler<bool>? StartWithWindowsToggled;

    public TrayIconManager()
    {
        _idleIcon = LoadAppIcon();
        _recordingIcon = CreateRecordingIcon(_idleIcon);
        _recordImage = DrawShape(g =>
        {
            using var brush = new SolidBrush(RecordRed);
            g.FillEllipse(brush, 3f, 3f, 10f, 10f);
        });
        _stopImage = DrawShape(g =>
        {
            using var brush = new SolidBrush(MenuText);
            using var path = RoundedRect(new RectangleF(3.5f, 3.5f, 9f, 9f), 2f);
            g.FillPath(brush, path);
        });

        var iconFont = FindIconFont();

        _toggleRecordingItem = new ToolStripMenuItem("Iniciar gravação", _recordImage, (_, _) => ToggleRecordingRequested?.Invoke(this, EventArgs.Empty));
        var settingsItem = new ToolStripMenuItem("Abrir Mic Recorder", Glyph(iconFont, '\uE713'), (_, _) => OpenSettingsRequested?.Invoke(this, EventArgs.Empty));
        var folderItem = new ToolStripMenuItem("Pasta de gravações", Glyph(iconFont, '\uE838'), (_, _) => OpenFolderRequested?.Invoke(this, EventArgs.Empty));
        _startWithWindowsItem = new ToolStripMenuItem("Iniciar com o Windows") { CheckOnClick = true };
        _startWithWindowsItem.Click += (_, _) => StartWithWindowsToggled?.Invoke(this, _startWithWindowsItem.Checked);
        var exitItem = new ToolStripMenuItem("Sair", Glyph(iconFont, '\uE7E8'), (_, _) => ExitRequested?.Invoke(this, EventArgs.Empty));

        _menu = new ContextMenuStrip
        {
            Renderer = new DarkMenuRenderer(),
            Font = new Font("Segoe UI", 9.75f),
            Padding = new Padding(2, 4, 2, 4)
        };
        _menu.HandleCreated += (_, _) => RoundCorners(_menu.Handle);

        _menu.Items.Add(_toggleRecordingItem);
        _menu.Items.Add(new ToolStripSeparator());
        _menu.Items.Add(settingsItem);
        _menu.Items.Add(folderItem);
        _menu.Items.Add(_startWithWindowsItem);
        _menu.Items.Add(new ToolStripSeparator());
        _menu.Items.Add(exitItem);

        foreach (ToolStripItem item in _menu.Items)
        {
            if (item is ToolStripMenuItem menuItem)
            {
                menuItem.Padding = new Padding(4, 5, 4, 5);
            }
        }

        _notifyIcon = new NotifyIcon
        {
            Icon = _idleIcon,
            Text = "Mic Recorder · parado",
            Visible = true,
            ContextMenuStrip = _menu
        };

        _notifyIcon.MouseClick += (_, e) =>
        {
            if (e.Button == MouseButtons.Left)
            {
                OpenSettingsRequested?.Invoke(this, EventArgs.Empty);
            }
        };
    }

    public void SetRecordingState(bool isRecording)
    {
        _toggleRecordingItem.Text = isRecording ? "Parar gravação" : "Iniciar gravação";
        _toggleRecordingItem.Image = isRecording ? _stopImage : _recordImage;
        _notifyIcon.Icon = isRecording ? _recordingIcon : _idleIcon;
        _notifyIcon.Text = isRecording ? "Mic Recorder · gravando" : "Mic Recorder · parado";
    }

    public void SetStartWithWindows(bool enabled)
    {
        _startWithWindowsItem.Checked = enabled;
    }

    public void ShowBalloon(string title, string text)
    {
        _notifyIcon.BalloonTipTitle = title;
        _notifyIcon.BalloonTipText = text;
        _notifyIcon.ShowBalloonTip(4000);
    }

    public void Dispose()
    {
        _notifyIcon.Visible = false;
        _notifyIcon.Dispose();
        _menu.Dispose();
        _idleIcon.Dispose();
        _recordingIcon.Dispose();
        _recordImage.Dispose();
        _stopImage.Dispose();
    }

    private static Icon LoadAppIcon()
    {
        var resource = System.Windows.Application.GetResourceStream(new Uri("pack://application:,,,/Assets/app.ico"));
        if (resource is null) return (Icon)SystemIcons.Application.Clone();

        using var stream = resource.Stream;
        return new Icon(stream, SystemInformation.SmallIconSize);
    }

    private static Icon CreateRecordingIcon(Icon baseIcon)
    {
        var size = baseIcon.Size;
        using var bitmap = new Bitmap(size.Width, size.Height, PixelFormat.Format32bppArgb);
        using (var g = Graphics.FromImage(bitmap))
        {
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.DrawIcon(baseIcon, new Rectangle(0, 0, size.Width, size.Height));

            var diameter = size.Width * 0.55f;
            var dot = new RectangleF(size.Width - diameter, size.Height - diameter, diameter, diameter);
            using var ring = new SolidBrush(Color.White);
            g.FillEllipse(ring, dot);
            dot.Inflate(-size.Width * 0.08f, -size.Height * 0.08f);
            using var red = new SolidBrush(RecordRed);
            g.FillEllipse(red, dot);
        }

        var handle = bitmap.GetHicon();
        try
        {
            using var temporary = Icon.FromHandle(handle);
            return (Icon)temporary.Clone();
        }
        finally
        {
            DestroyIcon(handle);
        }
    }

    private static Bitmap DrawShape(Action<Graphics> draw)
    {
        var bitmap = new Bitmap(16, 16, PixelFormat.Format32bppArgb);
        using var g = Graphics.FromImage(bitmap);
        g.SmoothingMode = SmoothingMode.AntiAlias;
        draw(g);
        return bitmap;
    }

    private static GraphicsPath RoundedRect(RectangleF r, float radius)
    {
        var d = radius * 2;
        var path = new GraphicsPath();
        path.AddArc(r.X, r.Y, d, d, 180, 90);
        path.AddArc(r.Right - d, r.Y, d, d, 270, 90);
        path.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90);
        path.AddArc(r.X, r.Bottom - d, d, d, 90, 90);
        path.CloseFigure();
        return path;
    }

    /// <summary>Fonte de ícones do próprio Windows (Fluent no 11, MDL2 no 10); sem ela os itens ficam só com texto.</summary>
    private static FontFamily? FindIconFont()
    {
        foreach (var name in new[] { "Segoe Fluent Icons", "Segoe MDL2 Assets" })
        {
            try
            {
                return new FontFamily(name);
            }
            catch (ArgumentException)
            {
            }
        }
        return null;
    }

    private static Bitmap? Glyph(FontFamily? family, char glyph)
    {
        if (family is null) return null;

        return DrawShape(g =>
        {
            g.TextRenderingHint = TextRenderingHint.AntiAliasGridFit;
            using var font = new Font(family, 12f, FontStyle.Regular, GraphicsUnit.Pixel);
            using var brush = new SolidBrush(MenuText);
            using var format = new StringFormat { Alignment = StringAlignment.Center, LineAlignment = StringAlignment.Center };
            g.DrawString(glyph.ToString(), font, brush, new RectangleF(0, 0, 16, 16), format);
        });
    }

    private static void RoundCorners(IntPtr handle)
    {
        const int DwmwaWindowCornerPreference = 33;
        int round = 2;
        // só tem efeito no Windows 11; no 10 a chamada falha silenciosamente e o menu fica reto
        _ = DwmSetWindowAttribute(handle, DwmwaWindowCornerPreference, ref round, sizeof(int));
    }

    [DllImport("user32.dll")]
    private static extern bool DestroyIcon(IntPtr handle);

    [DllImport("dwmapi.dll")]
    private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attribute, ref int value, int size);

    private sealed class DarkMenuRenderer : ToolStripProfessionalRenderer
    {
        public DarkMenuRenderer() : base(new DarkMenuColors())
        {
            RoundedEdges = false;
        }

        protected override void OnRenderItemText(ToolStripItemTextRenderEventArgs e)
        {
            e.TextColor = e.Item.Enabled ? MenuText : Color.FromArgb(140, 140, 140);
            base.OnRenderItemText(e);
        }

        protected override void OnRenderItemCheck(ToolStripItemImageRenderEventArgs e)
        {
            var r = e.ImageRectangle;
            var g = e.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            using var pen = new Pen(MenuText, 1.6f) { StartCap = LineCap.Round, EndCap = LineCap.Round, LineJoin = LineJoin.Round };
            g.DrawLines(pen, new[]
            {
                new PointF(r.X + r.Width * 0.2f, r.Y + r.Height * 0.52f),
                new PointF(r.X + r.Width * 0.42f, r.Y + r.Height * 0.72f),
                new PointF(r.X + r.Width * 0.8f, r.Y + r.Height * 0.3f)
            });
        }
    }

    private sealed class DarkMenuColors : ProfessionalColorTable
    {
        private static readonly Color Background = Color.FromArgb(44, 44, 44);
        private static readonly Color Hover = Color.FromArgb(62, 62, 62);
        private static readonly Color Border = Color.FromArgb(68, 68, 68);

        public override Color ToolStripDropDownBackground => Background;
        public override Color ImageMarginGradientBegin => Background;
        public override Color ImageMarginGradientMiddle => Background;
        public override Color ImageMarginGradientEnd => Background;
        public override Color MenuBorder => Border;
        public override Color MenuItemBorder => Hover;
        public override Color MenuItemSelected => Hover;
        public override Color MenuItemSelectedGradientBegin => Hover;
        public override Color MenuItemSelectedGradientEnd => Hover;
        public override Color MenuItemPressedGradientBegin => Hover;
        public override Color MenuItemPressedGradientEnd => Hover;
        public override Color SeparatorDark => Border;
        public override Color SeparatorLight => Background;
        public override Color CheckBackground => Background;
        public override Color CheckSelectedBackground => Hover;
        public override Color CheckPressedBackground => Hover;
    }
}
