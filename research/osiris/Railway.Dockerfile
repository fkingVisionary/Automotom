FROM node:24-bookworm-slim
WORKDIR /app
COPY corporate.mjs research.mjs research.html access.mjs agents.mjs breadth.mjs brief.mjs dashboard.html dashboard.mjs desk.html eae-osiris.mjs evidence.mjs feeds.mjs intelligence.mjs market.mjs monitor.mjs relationships.mjs start.mjs weather.mjs railway.mjs ./
RUN for file in *.mjs; do node --check "$file" || exit 1; done
ENV HOME=/data
CMD ["node","railway.mjs"]
