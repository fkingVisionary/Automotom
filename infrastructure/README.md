# infrastructure

Deployment and operations assets, not application code:

- Dockerfiles and Compose for development (P0-010).
- Cloud deployment configuration (P0-010).
- Backup and restore procedures (P0-012).

This directory is not part of the pnpm workspace and holds no TypeScript packages. Keep everything here portable across cloud providers, and never commit secrets or real credentials.
