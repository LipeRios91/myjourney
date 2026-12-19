using System.Globalization;
using DocumentFormat.OpenXml;
using DocumentFormat.OpenXml.Packaging;
using W = DocumentFormat.OpenXml.Wordprocessing;

namespace MicRecorder.Meetings;

public static class MeetingDocumentWriter
{
    private const string AccentColor = "3B6FE0";
    private const string MutedColor = "6B6B6B";

    public static void Write(
        string path,
        MeetingSession session,
        string title,
        MeetingSummary? summary,
        string? summaryProblem,
        IReadOnlyList<TranscriptSegment> transcript,
        string audioFileName)
    {
        using var document = WordprocessingDocument.Create(path, WordprocessingDocumentType.Document);
        var main = document.AddMainDocumentPart();
        var body = new W.Body();
        main.Document = new W.Document(body);

        body.Append(Heading(title, 36));

        var kind = session.Kind == MeetingKind.Projeto && !string.IsNullOrEmpty(session.ProjectName)
            ? $"Projeto: {session.ProjectName}"
            : "Reunião interna";
        body.Append(Muted(
            $"{session.StartedAt.ToString("dddd, dd 'de' MMMM 'de' yyyy 'às' HH:mm", CultureInfo.GetCultureInfo("pt-BR"))} · " +
            $"{FormatDuration(session.Duration)} · {kind} · Áudio: {audioFileName}"));

        if (summary is null)
        {
            body.Append(Heading("Resumo", 28));
            body.Append(Plain($"O resumo não foi gerado: {summaryProblem ?? "motivo desconhecido"}. A transcrição completa está abaixo."));
        }
        else
        {
            body.Append(Heading("Resumo", 28));
            foreach (var paragraph in summary.Resumo.Split('\n', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
            {
                body.Append(Plain(paragraph));
            }

            AppendList(body, "Insights", summary.Insights);
            AppendList(body, "Decisões", summary.Decisoes);
            AppendList(body, "Pendências", summary.Pendencias);

            body.Append(Heading("Ações", 28));
            if (summary.Acoes.Count == 0)
            {
                body.Append(Muted("Nenhuma ação combinada."));
            }
            else
            {
                body.Append(ActionsTable(summary.Acoes));
            }
        }

        body.Append(Heading("Transcrição", 28));
        if (transcript.Count == 0)
        {
            body.Append(Muted("Nenhuma fala reconhecida na gravação."));
        }
        foreach (var segment in transcript)
        {
            var paragraph = new W.Paragraph(new W.ParagraphProperties(new W.SpacingBetweenLines { After = "80" }));
            paragraph.Append(TextRun($"[{WhisperTranscriber.FormatTime(segment.Start)}] ", color: MutedColor));
            if (segment.Speaker is not null)
            {
                paragraph.Append(TextRun(segment.Speaker + ": ", bold: true));
            }
            paragraph.Append(TextRun(segment.Text));
            body.Append(paragraph);
        }

        body.Append(new W.SectionProperties(
            new W.PageSize { Width = 11906U, Height = 16838U },
            new W.PageMargin { Top = 1134, Right = 1134U, Bottom = 1134, Left = 1134U, Header = 708U, Footer = 708U, Gutter = 0U }));

        main.Document.Save();
    }

    private static void AppendList(W.Body body, string heading, IReadOnlyList<string> items)
    {
        body.Append(Heading(heading, 28));
        if (items.Count == 0)
        {
            body.Append(Muted("Nada registrado."));
            return;
        }

        foreach (var item in items)
        {
            body.Append(new W.Paragraph(
                new W.ParagraphProperties(
                    new W.SpacingBetweenLines { After = "60" },
                    new W.Indentation { Left = "360", Hanging = "240" }),
                TextRun("•  " + item)));
        }
    }

    private static W.Table ActionsTable(IReadOnlyList<MeetingAction> actions)
    {
        var border = new W.TableBorders(
            new W.TopBorder { Val = W.BorderValues.Single, Size = 4, Color = "D0D0D0" },
            new W.BottomBorder { Val = W.BorderValues.Single, Size = 4, Color = "D0D0D0" },
            new W.InsideHorizontalBorder { Val = W.BorderValues.Single, Size = 4, Color = "D0D0D0" });

        // ordem exigida pelo formato do Word: largura antes das bordas
        var table = new W.Table(
            new W.TableProperties(
                new W.TableWidth { Width = "5000", Type = W.TableWidthUnitValues.Pct },
                border),
            // largura útil de uma página A4 com as margens do documento: 9638 twips
            new W.TableGrid(
                new W.GridColumn { Width = "5590" },
                new W.GridColumn { Width = "2024" },
                new W.GridColumn { Width = "2024" }));

        table.Append(Row(true, "O que", "Responsável", "Prazo"));
        foreach (var action in actions)
        {
            table.Append(Row(false, action.Descricao, action.Responsavel, action.Prazo));
        }
        return table;
    }

    private static W.TableRow Row(bool header, params string[] cells)
    {
        var row = new W.TableRow();
        for (int i = 0; i < cells.Length; i++)
        {
            var width = i == 0 ? "2900" : "1050";
            row.Append(new W.TableCell(
                new W.TableCellProperties(new W.TableCellWidth { Width = width, Type = W.TableWidthUnitValues.Pct }),
                new W.Paragraph(
                    new W.ParagraphProperties(new W.SpacingBetweenLines { Before = "60", After = "60" }),
                    TextRun(cells[i], bold: header, color: header ? MutedColor : null))));
        }
        return row;
    }

    private static W.Paragraph Heading(string text, int halfPoints) => new(
        new W.ParagraphProperties(new W.SpacingBetweenLines { Before = "240", After = "120" }),
        TextRun(text, bold: true, size: halfPoints, color: halfPoints > 30 ? null : AccentColor));

    private static W.Paragraph Plain(string text) => new(
        new W.ParagraphProperties(new W.SpacingBetweenLines { After = "120" }),
        TextRun(text));

    private static W.Paragraph Muted(string text) => new(
        new W.ParagraphProperties(new W.SpacingBetweenLines { After = "120" }),
        TextRun(text, color: MutedColor));

    private static W.Run TextRun(string text, bool bold = false, int? size = null, string? color = null)
    {
        var properties = new W.RunProperties(new W.RunFonts { Ascii = "Segoe UI", HighAnsi = "Segoe UI" });
        if (bold) properties.Append(new W.Bold());
        if (color is not null) properties.Append(new W.Color { Val = color });
        properties.Append(new W.FontSize { Val = (size ?? 21).ToString(CultureInfo.InvariantCulture) });

        return new W.Run(properties, new W.Text(text) { Space = SpaceProcessingModeValues.Preserve });
    }

    private static string FormatDuration(TimeSpan duration) =>
        duration.TotalHours >= 1
            ? $"{(int)duration.TotalHours} h {duration.Minutes} min"
            : $"{Math.Max(1, (int)Math.Round(duration.TotalMinutes))} min";
}
