# Mic Recorder (Windows)

App de gravação de reuniões para Windows, feito em C# / WPF (.NET 8), usando
[NAudio](https://github.com/naudio/NAudio) para captura de áudio via WASAPI,
[WPF-UI](https://github.com/lepoco/wpfui) para o visual Fluent do Windows 11,
[Whisper.net](https://github.com/sandrohanea/whisper.net) para a transcrição local
e a API do Claude (Anthropic) para o resumo.

A ideia: gravar cada reunião (o que você **fala** no microfone e o que você
**ouve** pelo computador) e, ao terminar, ter na pasta certa o áudio e um
documento Word com resumo, insights, decisões, pendências, ações e a
transcrição completa.

## Baixar e instalar

1. Baixe o **[MicRecorder.exe](https://github.com/LipeRios91/myjourney/releases/latest/download/MicRecorder.exe)**
   (sempre a versão mais recente; o histórico fica em
   [Releases](https://github.com/LipeRios91/myjourney/releases)).
2. Dê dois cliques. Não precisa instalar .NET nem mais nada — é um arquivo só.
3. Se o Windows mostrar "O Windows protegeu o computador": **Mais informações**
   → **Executar assim mesmo** (o app não tem assinatura digital paga). Se o
   bloqueio for do "Controle de Aplicativo Inteligente", ele precisa estar
   desligado em Segurança do Windows → Controle de aplicativos e do navegador.
4. Para o resumo, cole uma chave da API da Anthropic em **Transcrição e resumo**
   (crie em console.anthropic.com → API Keys). Sem a chave, as reuniões são
   salvas só com a transcrição.

A transcrição usa o Whisper rodando no próprio PC e precisa do
[Visual C++ Redistributable (x64)](https://aka.ms/vs/17/release/vc_redist.x64.exe),
que a maioria dos computadores já tem. Na primeira reunião o app baixa o
modelo de transcrição (60 MB a 550 MB, conforme a qualidade escolhida).

## Como funciona

- **Uma reunião = do Gravar ao Parar**: microfone e saída de som (WASAPI
  loopback) gravados juntos num WAV estéreo contínuo — canal esquerdo = sua
  voz, canal direito = o que o computador toca. Encerra sozinho depois de
  alguns minutos de silêncio (configurável; zero = nunca).
- **Sensibilidade do microfone**: ganho de 25% a 400% aplicado à sua voz na
  gravação, nos medidores e no detector de fala; dá para mudar durante a gravação.
- **Testar gravação**: grava 5 segundos e toca em seguida, para conferir o volume.
- **Ao terminar**: uma janela pergunta se a reunião foi **interna** (vai para
  `Reunioes internas`) ou de **projeto** (lista as pastas de `Projetos VIA`,
  com busca), e um título opcional. "Decidir depois" deixa a reunião
  esperando na lista; nada é apagado sem confirmação.
- **Processamento em segundo plano**, uma reunião por vez, com progresso na lista:
  1. o áudio vira MP3 mono (pelo codificador do Windows);
  2. o Whisper transcreve em português no PC (silêncios longos são encurtados
     antes, o que acelera e evita frases inventadas em trechos mudos);
  3. cada fala é marcada como "Você" ou "Participantes" pelo canal que estava mais alto;
  4. só o **texto** vai para o Claude (Claude Opus 5.5), que devolve título,
     resumo, insights, decisões, pendências e ações com responsável e prazo;
  5. na pasta escolhida fica `AAAA-MM-DD HHhmm - Título\` com o `.mp3` e o `.docx`.
- **Nada se perde**: cada reunião tem sua pasta de trabalho em
  `%LocalAppData%\MicRecorder\Sessoes` até ser salva no destino; se o app
  fechar no meio (até durante a gravação), ela reaparece na lista ao abrir de novo.
- **Bandeja do sistema**: ícone com ponto vermelho enquanto grava; menu com
  iniciar/parar, abrir o app, pasta de gravações, "Iniciar com o Windows" e sair.
- **Confirmação por voz**: com a gravação desligada, o app só mede o volume do
  microfone (não grava nada) e, se você começar a falar, pergunta se quer gravar.

## Build automático

Todo push que mexe em `mic-recorder-windows/` neste branch roda o workflow
`.github/workflows/mic-recorder.yml` num runner Windows do GitHub: ele compila
o `MicRecorder.exe` e publica uma Release nova (`mic-recorder-v2.0.N`), que vira
a "latest" do link de download acima.

## Compilar localmente (opcional)

Só necessário para quem for editar o código. Requer Windows 10/11 e o
[.NET 8 SDK](https://dotnet.microsoft.com/download).

```powershell
cd MicRecorder
dotnet run                 # rodar direto
dotnet publish -c Release  # gera bin\Release\net8.0-windows\win-x64\publish\MicRecorder.exe
```

O projeto já vem configurado para gerar um único `.exe` autocontido (runtime,
DLLs nativas do WPF e o motor do Whisper embutidos).

## Estrutura

```
MicRecorder/
  Assets/app.ico                # ícone do app, da janela e da bandeja
  Audio/
    AudioDeviceInfo.cs          # lista microfones e saídas de som disponíveis
    AudioLevel.cs               # cálculo de RMS (nível de volume)
    MonoMixSampleProvider.cs    # reduz qualquer fonte multicanal pra mono
    VoiceActivityMonitor.cs     # escuta o mic só pra detectar "começou a falar" (não grava)
    DualSourceRecorder.cs       # mic + sistema num WAV estéreo contínuo, ganho e auto-encerramento
  Meetings/
    MeetingSession.cs           # estado de uma reunião (session.json na pasta de trabalho)
    MeetingStore.cs             # pastas de trabalho em %LocalAppData% e histórico
    AudioExporter.cs            # MP3, entrada do Whisper (silêncios encurtados), volume por canal
    WhisperTranscriber.cs       # motor nativo embutido, download do modelo, transcrição, quem falou
    ClaudeSummarizer.cs         # resumo estruturado via API da Anthropic
    MeetingDocumentWriter.cs    # documento Word
    MeetingProcessor.cs         # fila: áudio → transcrição → resumo → arquivos no destino
  Settings/
    AppSettings.cs              # %AppData%\MicRecorder\settings.json (chave da API via DPAPI)
    StartupRegistration.cs      # liga/desliga "iniciar com o Windows"
  Tray/
    TrayIconManager.cs          # ícone, estado de gravação e menu escuro da bandeja
  VoiceDetectedWindow.xaml(.cs) # aviso "você começou a falar" no canto da tela
  SaveMeetingWindow.xaml(.cs)   # fim da reunião: interna ou projeto, pasta, título
  MainWindow.xaml(.cs)          # janela principal (status, reuniões, captura, transcrição)
  App.xaml(.cs)                 # tema Fluent + orquestra bandeja, janela e ciclo de vida
```
