using MicRecorder.Meetings;
using NAudio.MediaFoundation;
using NAudio.Wave;
using NAudio.Wave.SampleProviders;

var dir = Path.Combine(Path.GetTempPath(), "mp3check");
if (Directory.Exists(dir)) Directory.Delete(dir, true);
Directory.CreateDirectory(dir);
var wav = Path.Combine(dir, "gravacao.wav");

// mesmo formato que o gravador do app escreve: 48 kHz, 16-bit, estéreo
using (var w = new WaveFileWriter(wav, new WaveFormat(48000, 16, 2)))
{
    var left = new SignalGenerator(48000, 1) { Type = SignalGeneratorType.Sin, Frequency = 440, Gain = 0.3 };
    var right = new SignalGenerator(48000, 1) { Type = SignalGeneratorType.Sin, Frequency = 660, Gain = 0.3 };
    var l = new float[4800]; var r = new float[4800]; var inter = new float[9600];
    for (int block = 0; block < 300; block++) // 30 s
    {
        left.Read(l, 0, l.Length); right.Read(r, 0, r.Length);
        bool speak = (block / 20) % 2 == 0;
        for (int i = 0; i < 4800; i++) { inter[i * 2] = speak ? l[i] : 0; inter[i * 2 + 1] = speak ? 0 : r[i]; }
        w.WriteSamples(inter, 0, inter.Length);
    }
}
Console.WriteLine($"WAV: {new FileInfo(wav).Length} bytes");

MediaFoundationApi.Startup();
Console.WriteLine("Tipos de saída MP3 para 48 kHz:");
foreach (var mt in MediaFoundationEncoder.GetOutputMediaTypes(AudioSubtypes.MFAudioFormat_MP3).Where(m => m.SampleRate == 48000))
    Console.WriteLine($"  {mt.ChannelCount} ch, {mt.AverageBytesPerSecond * 8 / 1000} kbps");

var audio = AudioExporter.Export(wav, dir, 0.02);
Console.WriteLine($"Arquivo final: {Path.GetFileName(audio.ArchivePath)} · {new FileInfo(audio.ArchivePath).Length} bytes");
var head = File.ReadAllBytes(audio.ArchivePath).Take(48).Select(b => b.ToString("X2"));
Console.WriteLine("Primeiros bytes: " + string.Join(" ", head));

try
{
    using var mp3 = new Mp3FileReader(audio.ArchivePath);
    long total = 0; var buffer = new byte[65536]; int n;
    while ((n = mp3.Read(buffer, 0, buffer.Length)) > 0) total += n;
    Console.WriteLine($"Mp3FileReader: duração {mp3.TotalTime} · {mp3.Mp3WaveFormat} · decodificou {total} bytes");
}
catch (Exception ex) { Console.WriteLine("Mp3FileReader falhou: " + ex); }

try
{
    using var mf = new MediaFoundationReader(audio.ArchivePath);
    long total = 0; var buffer = new byte[65536]; int n;
    while ((n = mf.Read(buffer, 0, buffer.Length)) > 0) total += n;
    Console.WriteLine($"MediaFoundationReader: duração {mf.TotalTime} · {mf.WaveFormat} · decodificou {total} bytes");
}
catch (Exception ex) { Console.WriteLine("MediaFoundationReader falhou: " + ex); }
