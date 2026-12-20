# Finanças — gestão financeira da casa (PWA)

App web instalável no iPhone (PWA), pensada para dar **o mínimo de trabalho possível**:

- **Registo rápido**: abre já no teclado numérico. Valor + 1 toque na categoria = gravado (com "Desfazer"). A categoria mais provável fica realçada (pela hora e pelo valor).
- **Várias contas, de duas pessoas** (CGD, ActivoBank, Revolut, Trade Republic, dinheiro…), com **saldo estimado** por conta.
- **Importar extratos** (CSV, Excel; PDF e capturas de ecrã com IA): deteta colunas e formatos portugueses, ignora duplicados, **liga-se ao que já registaram à mão** (fica "confirmado") e **corrige o saldo** com o saldo do banco.
- **Categorização automática**: regras portuguesas (Continente, Galp, EDP, Netflix…), regras que a app aprende com as vossas correções e IA (Gemini) para o resto. Transferências entre contas próprias são detetadas.
- **Despesas e receitas fixas** lançadas sozinhas todos os meses (renda, contas, salário), mais deteção de pagamentos que se repetem.
- **Orçamento por categoria** com aviso aos 80% e preenchimento automático pela média.
- **Resumo do mês**: entradas, saídas, sobra, previsão até ao fim do mês, categorias vs. mês anterior, últimos 6 meses e por pessoa.
- **Objetivos de poupança** (manuais ou ligados ao saldo de uma conta).
- **Sincronização entre telemóveis** através de um ficheiro JSON num **repositório GitHub privado**.

Não tem servidor nem build: são ficheiros estáticos (HTML/CSS/JS) servidos pelo GitHub Pages.

## Como funciona o saldo

Cada conta tem um "saldo de referência": o saldo do último extrato importado (ou um acerto manual). O saldo estimado = esse valor + os movimentos que ainda não estavam nele (registos manuais, fixas lançadas, movimentos posteriores). Ao importar um extrato novo com saldo, a referência passa a ser a do banco.

## Configuração

1. **Repositório privado dos dados**: cria `financas-dados` (privado, pode ficar vazio).
2. **Token**: GitHub → Settings → Developer settings → Personal access tokens → *Fine-grained tokens* → Generate new token
   - Repository access: *Only select repositories* → `financas-dados`
   - Permissions → Repository permissions → **Contents: Read and write**
3. **iPhone**: abre o link do GitHub Pages no Safari → Partilhar → *Adicionar ao ecrã principal*. Abre a app pelo ícone → Definições → preenche utilizador, repositório e token → *Guardar e testar*.
4. Repete o passo 3 no segundo telemóvel e escolhe "Este telemóvel é de".
5. (Opcional) **Gemini**: cola a chave do <https://aistudio.google.com/apikey> em Definições (pode ser a mesma das Refeições).

## Publicar uma nova versão

Altera os ficheiros, sobe a versão em `sw.js` (`VERSION`) e em `js/views/settings.js` (`APP_VERSION`) e faz upload para o repositório. A app atualiza-se sozinha na abertura seguinte.

## Estrutura

```
index.html, manifest.webmanifest, sw.js   # app e PWA
css/app.css
js/app.js        # router e arranque
js/store.js      # dados locais e merge
js/sync.js       # GitHub
js/ai.js         # Gemini (categorizar, ler PDF/imagens)
js/finance.js    # categorias, saldos, fixas, regras, estatísticas
js/importer.js   # leitura e importação de extratos
js/sheets.js     # janelas (movimento, conta, importação, revisão, fixas, objetivos)
js/views/*.js    # ecrãs
icons/
```
