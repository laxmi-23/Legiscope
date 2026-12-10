FROM python:3.11-slim

RUN useradd -m -u 1000 user

WORKDIR /app

RUN chown -R user:user /app

USER user
ENV PATH="/home/user/.local/bin:$PATH"

COPY --chown=user requirements.txt requirements.txt
RUN pip install --no-cache-dir -r requirements.txt

COPY --chown=user . .

# Ensure chroma_db folder exists and is writable
RUN mkdir -p /app/legal_cases_chroma_db && chown -R user:user /app/legal_cases_chroma_db

EXPOSE 7860

CMD ["uvicorn", "main_api:app", "--host", "0.0.0.0", "--port", "7860"]
