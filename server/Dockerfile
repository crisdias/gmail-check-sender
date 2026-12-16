FROM python:3.13-slim
WORKDIR /app
RUN mkdir /data && chown 10001:10001 /data
COPY feeds.py /app/
USER 10001:10001
ENTRYPOINT ["python", "-IBu", "/app/feeds.py", "--container", "--data", "/data"]
