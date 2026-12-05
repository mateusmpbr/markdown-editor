# Bem-vindo ao Editor Markdown

Este é um editor **local**: os arquivos ficam na pasta `docs/` do seu computador e são salvos automaticamente enquanto você digita.

> [!TIP]
> Use os botões **Editor / Dividido / Visualizar** no topo (ou `Alt+1`, `Alt+2`, `Alt+3`) para mudar o layout.

## Formatação

Texto em **negrito**, *itálico*, ~~tachado~~, ==destacado== e `código inline`.
Links como [este](https://commonmark.org) e endereços soltos: https://www.markdownguide.org

## Listas

- Itens com marcador
  - e subitens (use `Tab` / `Shift+Tab`)
- Pressione `Enter` no fim de um item para criar o próximo

1. Listas numeradas
2. também continuam sozinhas

### Tarefas

- [x] Instalar o editor
- [ ] Clicar nesta caixa na visualização para marcá-la
- [ ] Escrever algo incrível

## Tabela

| Atalho          | Ação                    |
| --------------- | ----------------------- |
| `Ctrl+S`        | Salvar agora            |
| `Ctrl+B`        | Negrito                 |
| `Ctrl+I`        | Itálico                 |
| `Ctrl+K`        | Link                    |
| `Ctrl+\`        | Mostrar/ocultar arquivos |
| `Ctrl+Alt+N`    | Novo arquivo            |

## Código

```js
function saudacao(nome) {
  return `Olá, ${nome}!`;
}
```

---

Links para outros arquivos `.md` (ex.: `[notas](notas/ideias.md)`) abrem direto no editor. Imagens com caminho relativo são carregadas da pasta de documentos.
