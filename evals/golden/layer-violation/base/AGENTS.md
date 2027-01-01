# Project tracker
Request flow: controller → service → repository.
- Controllers parse the request and map results to HTTP. They MUST NOT import `prisma` or hold business rules.
- Services hold business rules and throw `DomainError`.
- Repositories are the only files that import `prisma`.
