using System.Text.Json.Serialization;
using Anthropic;
using Anthropic.Exceptions;
using Anthropic.Helpers;
using Anthropic.Models.Beta.Messages;

namespace MicRecorder.Meetings;

public sealed class MeetingAction
{
    [JsonPropertyName("descricao")] public string Descricao { get; set; } = "";
    [JsonPropertyName("responsavel")] public string Responsavel { get; set; } = "";
    [JsonPropertyName("prazo")] public string Prazo { get; set; } = "";
}

public sealed class MeetingSummary
{
    [JsonPropertyName("titulo")] public string Titulo { get; set; } = "";
    [JsonPropertyName("resumo")] public string Resumo { get; set; } = "";
    [JsonPropertyName("insights")] public List<string> Insights { get; set; } = new();
    [JsonPropertyName("decisoes")] public List<string> Decisoes { get; set; } = new();
    [JsonPropertyName("pendencias")] public List<string> Pendencias { get; set; } = new();
    [JsonPropertyName("acoes")] public List<MeetingAction> Acoes { get; set; } = new();
}

/// <summary>Falha esperada ao resumir (sem chave, chave inválida, sem crédito, sem internet): a reunião é salva sem resumo.</summary>
public sealed class SummaryUnavailableException(string message, Exception? inner = null) : Exception(message, inner);

public static class ClaudeSummarizer
{
    private const string ModelId = "claude-opus-5-5";

    private const string SystemPrompt = """
        Você transforma a transcrição de uma reunião de trabalho em uma ata objetiva, em português do Brasil.

        Sobre a transcrição:
        - Foi gerada automaticamente a partir do áudio e pode ter palavras erradas, nomes grafados de forma errada e frases cortadas. Interprete pelo contexto e corrija nomes óbvios.
        - Quando houver rótulo de quem falou, "Você" é a pessoa que gravou a reunião (o dono desta ata) e "Participantes" são as outras pessoas, que estavam do outro lado da chamada. Esse rótulo é estimado pelo canal de áudio e pode errar em falas sobrepostas.
        - Cada linha começa com o horário [mm:ss] desde o início da gravação.

        O que preencher:
        - titulo: um título curto (até 8 palavras) que diga do que a reunião tratou, sem data.
        - resumo: de 1 a 3 parágrafos com o contexto, o que foi discutido e o desfecho.
        - insights: observações que não são óbvias numa leitura rápida: riscos, oportunidades, preocupações ou sinais de insatisfação, dependências escondidas, divergências entre as pessoas. Cada item em uma frase.
        - decisoes: o que ficou decidido, de fato.
        - pendencias: o que ficou em aberto: perguntas sem resposta, assuntos adiados, coisas que dependem de alguém ou de uma informação que ainda não existe.
        - acoes: tarefas concretas combinadas. Em responsavel, use o nome mencionado; "Você" quando a tarefa ficou com quem gravou; "A definir" quando ninguém assumiu. Em prazo, use o prazo dito na reunião ou "Não definido".

        Registre apenas o que aparece na transcrição. Se uma lista não tiver nada, deixe-a vazia em vez de inventar itens. Se a gravação não tiver conteúdo de reunião (só ruído ou poucas palavras soltas), diga isso no resumo e deixe as listas vazias.
        """;

    public static async Task<MeetingSummary> SummarizeAsync(string transcript, string meetingContext, CancellationToken cancellationToken = default)
    {
        var client = CreateClient();

        var parameters = new MessageCreateParams
        {
            Model = ModelId,
            MaxTokens = 64000,
            System = SystemPrompt,
            OutputConfig = new BetaOutputConfig
            {
                Effort = Effort.Medium,
                Format = StructuredOutput.CreateBetaJsonFormat<MeetingSummary>(),
            },
            // se o Claude recusar por um filtro de segurança, o próprio servidor tenta um modelo alternativo
            Betas = ["server-side-fallback-2026-07-01"],
            Fallbacks = new Default(),
            Messages =
            [
                new BetaUserMessageParam
                {
                    Content = $"{meetingContext}\n\n<transcricao>\n{transcript}\n</transcricao>"
                }
            ],
        };

        BetaMessage message;
        try
        {
            message = await client.Beta.Messages.CreateStreaming(parameters, cancellationToken).Aggregate();
        }
        catch (AnthropicUnauthorizedException ex)
        {
            throw new SummaryUnavailableException("A chave da API do Claude foi recusada. Confira a chave em Transcrição e resumo.", ex);
        }
        catch (AnthropicPaymentRequiredException ex)
        {
            throw new SummaryUnavailableException("A conta da API do Claude está sem créditos.", ex);
        }
        catch (AnthropicRateLimitException ex)
        {
            throw new SummaryUnavailableException("A API do Claude está limitando pedidos agora. Tente de novo em alguns minutos.", ex);
        }
        catch (AnthropicServiceException ex)
        {
            throw new SummaryUnavailableException($"A API do Claude respondeu com erro: {ex.Message}", ex);
        }
        catch (AnthropicIOException ex)
        {
            throw new SummaryUnavailableException("Sem conexão com a API do Claude. Verifique a internet.", ex);
        }

        var stopReason = message.StopReason?.Raw();
        if (stopReason == "refusal")
        {
            throw new SummaryUnavailableException("O Claude recusou resumir esta reunião.");
        }

        var text = string.Concat(message.Content
            .Select(block => block.TryPickText(out BetaTextBlock? t) ? t.Text : null)
            .Where(t => t is not null));

        if (stopReason == "max_tokens" || string.IsNullOrWhiteSpace(text))
        {
            throw new SummaryUnavailableException("O resumo veio incompleto.");
        }

        return StructuredOutput.Parse<MeetingSummary>(text);
    }

    /// <summary>Confere a chave sem gerar custo (só consulta os dados do modelo).</summary>
    public static async Task TestKeyAsync(CancellationToken cancellationToken = default)
    {
        var client = CreateClient();
        try
        {
            await client.Models.Retrieve(ModelId, cancellationToken: cancellationToken);
        }
        catch (AnthropicUnauthorizedException ex)
        {
            throw new SummaryUnavailableException("Chave recusada pela Anthropic. Confira se copiou a chave inteira.", ex);
        }
        catch (AnthropicIOException ex)
        {
            throw new SummaryUnavailableException("Sem conexão com a API do Claude. Verifique a internet.", ex);
        }
        catch (AnthropicServiceException ex)
        {
            throw new SummaryUnavailableException($"A API do Claude respondeu com erro: {ex.Message}", ex);
        }
    }

    private static AnthropicClient CreateClient()
    {
        var apiKey = Settings.AppSettings.Current.GetApiKey();
        if (!string.IsNullOrEmpty(apiKey))
        {
            return new AnthropicClient { ApiKey = apiKey };
        }

        if (string.IsNullOrEmpty(Environment.GetEnvironmentVariable("ANTHROPIC_API_KEY")))
        {
            throw new SummaryUnavailableException("Nenhuma chave da API do Claude configurada. Adicione a chave em Transcrição e resumo.");
        }

        return new AnthropicClient();
    }
}
