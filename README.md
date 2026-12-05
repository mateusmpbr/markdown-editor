# Editor Markdown local

Um editor Markdown que roda no seu computador, com visualização ao vivo e salvamento automático em arquivos `.md` de verdade. Não tem dependências: basta ter o Node.js 18 ou mais novo.

## Como rodar

```bash
npm start
```

Depois abra **http://localhost:3000** no navegador.

Por padrão os documentos ficam em `./docs`. Para editar outra pasta:

```bash
node server.js ~/minhas-notas
# ou
MD_DIR=~/minhas-notas npm start
```

Para usar outra porta: `PORT=8080 npm start`.

## Recursos

- Editor e visualização lado a lado, com rolagem sincronizada e divisória ajustável
- Três modos: só editor, dividido e só visualização (`Alt+1`, `Alt+2`, `Alt+3`)
- Salvamento automático (e `Ctrl+S` para salvar na hora)
- Aviso de conflito se o arquivo for alterado por outro programa enquanto você edita; se você não tiver mudanças pendentes, o arquivo é recarregado sozinho
- Barra lateral com os arquivos (inclusive subpastas), filtro, criar, renomear/mover e excluir
- Excluir não apaga de vez: o arquivo vai para `.lixeira/`, dentro da pasta de documentos
- Sumário clicável a partir dos títulos
- Barra de formatação e atalhos: `Ctrl+B`, `Ctrl+I`, `Ctrl+K`, `Tab`/`Shift+Tab` para indentar
- `Enter` continua listas, listas numeradas, tarefas e citações
- Caixas de tarefa (`- [ ]`) clicáveis na visualização
- Links para outros `.md` abrem no editor; imagens com caminho relativo funcionam
- Tema claro e escuro
- Exportar como HTML e imprimir/salvar como PDF
- Contagem de palavras, caracteres e tempo de leitura

### Markdown suportado

Títulos, parágrafos, **negrito**, *itálico*, ~~tachado~~, ==destaque==, `código`, blocos de código, citações, alertas do GitHub (`> [!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]`, `[!CAUTION]`), listas aninhadas, listas de tarefas, tabelas com alinhamento, links, imagens, links automáticos e linhas horizontais.

HTML escrito dentro do Markdown aparece como texto e não é executado.

## Segurança

O servidor só escuta em `127.0.0.1` e só aceita requisições endereçadas a `localhost`. Ele só lê e grava arquivos Markdown dentro da pasta de documentos. Outros sites abertos no navegador não conseguem alterar seus arquivos.

## Estrutura

```
server.js            servidor HTTP e API de arquivos
public/index.html    interface
public/app.js        lógica do editor
public/markdown.js   conversor Markdown → HTML (próprio, sem bibliotecas)
public/style.css     estilos da interface
public/preview.css   estilos da visualização (também usados no HTML exportado)
docs/                seus documentos
test/                testes do conversor (npm test)
```
