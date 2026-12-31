FROM mcr.microsoft.com/dotnet/sdk:9.0 AS build
WORKDIR /src

COPY Lawyer.sln .
COPY Lawyer/Lawyer.csproj Lawyer/packages.lock.json Lawyer/
COPY Lawyer.Application/Lawyer.Application.csproj Lawyer.Application/packages.lock.json Lawyer.Application/
COPY Lawyer.Core/Lawyer.Core.csproj Lawyer.Core/packages.lock.json Lawyer.Core/
COPY Lawyer.Infrastructure/Lawyer.Infrastructure.csproj Lawyer.Infrastructure/packages.lock.json Lawyer.Infrastructure/
RUN dotnet restore Lawyer/Lawyer.csproj --locked-mode

COPY . .
RUN dotnet publish Lawyer/Lawyer.csproj --no-restore -c Release -o /app/publish

# Reads the law library, which is mounted at run time. Same Debian release as the runtime image.
FROM python:3.14-slim-bookworm AS python
RUN pip install --no-cache-dir --only-binary=:all: numpy==2.5.5 onnxruntime==1.32.0 tokenizers==0.22.2 \
    && pip uninstall -y pip \
    && find /usr/local -name __pycache__ -type d -prune -exec rm -rf {} +

FROM mcr.microsoft.com/dotnet/aspnet:9.0 AS runtime
WORKDIR /app

RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        curl \
        tesseract-ocr \
        libleptonica-dev \
        libsqlite3-0 \
    && ARCH_LIB_DIR="$(dirname "$(find /usr/lib -name 'libtesseract.so.5' | head -n 1)")" \
    && ln -sf "${ARCH_LIB_DIR}/libtesseract.so.5" "${ARCH_LIB_DIR}/libtesseract50.so" \
    && ln -sf "${ARCH_LIB_DIR}/liblept.so.5" "${ARCH_LIB_DIR}/libleptonica-1.82.0.so" \
    && apt-get clean \
    && rm -rf /var/lib/apt/lists/* /var/cache/apt/archives/*

COPY --from=python /usr/local/ /usr/local/
RUN ldconfig && python3 -c "import sqlite3, numpy, onnxruntime, tokenizers"

COPY --from=build /app/publish .

ENV LD_LIBRARY_PATH="/usr/lib/x86_64-linux-gnu:/app:/app/x64:/app/runtimes/linux-x64/native"

RUN ARCH_LIB_DIR="$(dirname "$(find /usr/lib -name 'libtesseract.so.5' | head -n 1)")" \
    && LIBDL_PATH="$(find /usr/lib /lib -name 'libdl.so.2' | head -n 1)" \
    && mkdir -p /app/x64 /app/runtimes/linux-x64/native \
    && for DIR in /app /app/x64 /app/runtimes/linux-x64/native; do \
         ln -sf "${ARCH_LIB_DIR}/libtesseract50.so" "${DIR}/libtesseract50.so" \
         && ln -sf "${ARCH_LIB_DIR}/libleptonica-1.82.0.so" "${DIR}/libleptonica-1.82.0.so" \
         && ln -sf "${LIBDL_PATH}" "${DIR}/libdl.so" ; \
       done

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD curl -f http://localhost:8080/health/ready || exit 1

EXPOSE 8080

ENTRYPOINT ["dotnet", "Lawyer.dll"]
