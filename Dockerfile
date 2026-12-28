FROM node:22-alpine
WORKDIR /app
COPY core.js package.json ./
COPY scripts/agent.mjs ./scripts/agent.mjs
# Paper signal only. No keys, no trades, no financial advice.
ENTRYPOINT ["node", "scripts/agent.mjs"]
CMD ["BTCUSDT"]
