# Conversor de Imagens para PNG

Aplicativo em Node.js e React para carregar imagens por upload ou URL, converter para PNG, redimensionar e melhorar a qualidade.

## Recursos

- Converte imagens para `PNG`
- Redimensiona mantendo proporção
- Melhorias de qualidade com opções `standard` e `high`
- Pré-visualização instantânea no frontend
- Comparação antes/depois após conversão

## Instalação

No diretório do projeto:

```bash
npm install
cd client
npm install
```

## Uso

No root do projeto:

```bash
npm start
```

Abra no navegador:

```text
http://localhost:4000
```

## Estrutura

- `server.js` - servidor Express e API de conversão
- `client/` - frontend React com Vite
- `uploads/` - imagens carregadas temporárias
- `outputs/` - imagens convertidas

## Observações

- O aplicativo agora é totalmente JavaScript, sem dependências Python.
- Para atualizar o frontend, edite `client/src/App.jsx` e rode `npm run build` em `client/`.
