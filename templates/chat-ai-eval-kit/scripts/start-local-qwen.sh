#!/usr/bin/env bash
# 启动本地 Qwen2.5-3B（GGUF）OpenAI 兼容服务 → http://127.0.0.1:8000/v1
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
MODEL="$ROOT/models/qwen2.5-3b-instruct-q4_k_m.gguf"
VENV="$ROOT/.venv-llm"

if [[ ! -f "$MODEL" ]]; then
  echo "缺少模型文件: $MODEL"
  exit 1
fi
if [[ ! -d "$VENV" ]]; then
  echo "缺少虚拟环境: $VENV"
  exit 1
fi

# shellcheck disable=SC1091
source "$VENV/bin/activate"
export LLAMA_CUBLAS=0
exec python -m llama_cpp.server \
  --model "$MODEL" \
  --model_alias qwen2.5:3b \
  --host 127.0.0.1 \
  --port 8000 \
  --n_ctx 4096 \
  --n_threads "${N_THREADS:-6}" \
  --chat_format chatml
