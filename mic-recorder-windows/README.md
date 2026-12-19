# Mic Recorder (Windows)

App de gravação para Windows, feito em C# / WPF (.NET 8), usando
[NAudio](https://github.com/naudio/NAudio) para captura de áudio via WASAPI e
[WPF-UI](https://github.com/lepoco/wpfui) para o visual Fluent do Windows 11.

A ideia: ligar o app e, no fim do dia, ter tudo gravado — tanto o que você
**falou** (microfone) quanto o que você **ouviu** (áudio do sistema: reuniões,
vídeos, músicas, etc.), pronto para transcrever depois com outra ferramenta.

## Baixar e instalar

1. Baixe o **[MicRecorder.exe](https://github.com/LipeRios91/myjourney/releases/latest/download/MicRecorder.exe)**
   (sempre a versão mais recente; o histórico fica em
   [Releases](https://github.com/LipeRios91/myjourney/releases)).
2. Dê dois cliques. Não precisa instalar .NET nem mais nada — é um arquivo só.
3. Se o Windows mostrar "O Windows protegeu o computador": **Mais informações**
   → **Executar assim mesmo** (acontece porque o app não tem assinatura digital paga).

Para usar em outro computador, basta baixar o mesmo arquivo lá. As
configurações (microfone, saída de som) ficam salvas por computador.

## Como funciona

- **Captura dupla e simultânea**: microfone (o que você fala) e a saída de
  áudio do sistema via WASAPI loopback (o que você ouve), sincronizados num
  único arquivo `.wav` estéreo — canal esquerdo = sua voz, canal direito = o
  que o sistema está tocando.
- **Segmentação por silêncio**: enquanto qualquer uma das duas fontes está
  ativa (falando ou tocando algo), grava no mesmo arquivo. Quando as duas
  ficam em silêncio por tempo suficiente (configurável), fecha a sessão atual;
  ao voltar a atividade, abre um novo arquivo — com um pequeno "pré-roll" pra
  não cortar o início.
- **Bandeja do sistema**: o app roda na bandeja (o ícone ganha um ponto
  vermelho enquanto grava). Botão direito no ícone: iniciar/parar gravação,
  abrir o app, abrir a pasta de gravações, "Iniciar com o Windows" e sair.
  Clique simples no ícone abre a janela.
- **Confirmação por voz**: quando a gravação está desligada, o app escuta o
  microfone só para detectar volume (nunca grava nada nesse modo) — se
  perceber que você começou a falar, mostra um aviso no canto da tela
  perguntando se quer ligar a gravação agora. Ignorar ou recusar soneca o
  aviso por 5 minutos.
- **Sessões gravadas**: a janela lista as últimas 50 sessões com data,
  duração e tamanho; clique duplo abre a gravação no player padrão.
- **100% local**: nenhum áudio sai da sua máquina. Este app não faz
  transcrição — só grava e organiza os arquivos.

## Onde ficam as gravações

`Documentos\MicRecorder\Gravacoes\sessao_AAAA-MM-DD_HH-mm-ss.wav`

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

O projeto já vem configurado para gerar um único `.exe` autocontido (runtime
e DLLs nativas do WPF embutidos e comprimidos).

## Estrutura

```
MicRecorder/
  Assets/app.ico                # ícone do app, da janela e da bandeja
  Audio/
    AudioDeviceInfo.cs          # lista microfones e saídas de som disponíveis
    AudioLevel.cs               # cálculo de RMS (nível de volume)
    MonoMixSampleProvider.cs    # reduz qualquer fonte multicanal pra mono
    VoiceActivityMonitor.cs     # escuta o mic só pra detectar "começou a falar" (não grava)
    DualSourceRecorder.cs       # captura mic + sistema, mixa em estéreo, segmenta por silêncio
  Settings/
    AppSettings.cs              # persistência em %AppData%\MicRecorder\settings.json
    StartupRegistration.cs      # liga/desliga "iniciar com o Windows"
  Tray/
    TrayIconManager.cs          # ícone, estado de gravação e menu escuro da bandeja
  VoiceDetectedWindow.xaml(.cs) # aviso "você começou a falar" no canto da tela
  MainWindow.xaml(.cs)          # janela principal (status, dispositivos, sessões)
  App.xaml(.cs)                 # tema Fluent + orquestra bandeja, janela e ciclo de vida
```
