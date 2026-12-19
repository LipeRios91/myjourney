using System.IO;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace MicRecorder.Settings;

public enum TranscriptionQuality
{
    Rapida,
    Equilibrada,
    Alta
}

public sealed class AppSettings
{
    private static readonly Lazy<AppSettings> CurrentInstance = new(Load);

    /// <summary>Instância única compartilhada pelo app inteiro, para nenhuma parte sobrescrever o que outra salvou.</summary>
    public static AppSettings Current => CurrentInstance.Value;

    public string? MicDeviceId { get; set; }
    public string? SystemDeviceId { get; set; }
    public double SilenceThreshold { get; set; } = 0.02;
    public double MicGain { get; set; } = 1.0;
    public double AutoStopMinutes { get; set; } = 5;
    public bool StartWithWindows { get; set; }
    public string InternalMeetingsFolder { get; set; } = @"C:\Users\ViaConsulting\Documents\Reunioes internas";
    public string ProjectsFolder { get; set; } = @"C:\Users\ViaConsulting\Documents\Projetos VIA";
    public TranscriptionQuality Quality { get; set; } = TranscriptionQuality.Alta;

    /// <summary>Chave da API da Anthropic criptografada com o DPAPI do Windows (só este usuário neste PC consegue ler).</summary>
    public string? EncryptedApiKey { get; set; }

    private static string FilePath => Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
        "MicRecorder", "settings.json");

    private static AppSettings Load()
    {
        try
        {
            if (File.Exists(FilePath))
            {
                var json = File.ReadAllText(FilePath);
                var settings = JsonSerializer.Deserialize<AppSettings>(json);
                if (settings is not null) return settings;
            }
        }
        catch (Exception)
        {
            // arquivo corrompido ou inacessível: cai para os valores padrão
        }

        return new AppSettings();
    }

    public void Save()
    {
        lock (CurrentInstance)
        {
            var dir = Path.GetDirectoryName(FilePath)!;
            Directory.CreateDirectory(dir);
            var json = JsonSerializer.Serialize(this, new JsonSerializerOptions { WriteIndented = true });
            File.WriteAllText(FilePath, json);
        }
    }

    public string? GetApiKey()
    {
        if (string.IsNullOrEmpty(EncryptedApiKey)) return null;

        try
        {
            var bytes = ProtectedData.Unprotect(Convert.FromBase64String(EncryptedApiKey), null, DataProtectionScope.CurrentUser);
            return Encoding.UTF8.GetString(bytes);
        }
        catch (CryptographicException)
        {
            // criada por outro usuário do Windows ou corrompida: tratar como ausente
            return null;
        }
        catch (FormatException)
        {
            return null;
        }
    }

    public void SetApiKey(string? apiKey)
    {
        EncryptedApiKey = string.IsNullOrWhiteSpace(apiKey)
            ? null
            : Convert.ToBase64String(ProtectedData.Protect(Encoding.UTF8.GetBytes(apiKey.Trim()), null, DataProtectionScope.CurrentUser));
        Save();
    }
}
