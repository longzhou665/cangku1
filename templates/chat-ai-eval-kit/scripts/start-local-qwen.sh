#!/usr/bin/env bash
# 启动本地 Qwen2.5-3B（GGUF）OpenAI 兼容服务 → http://127.0.0.1:8000/v1
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
MODEL="$ROOT/models/qwen2.5-3b-instruct-q4_k_m.gguf"
VENV="$ROOT/.venv-llm"
RUNTIME="$ROOT/config/local-runtime.json"

if [[ ! -f "$MODEL" ]]; then
  echo "缺少模型文件: $MODEL"
  exit 1
fi
if [[ ! -d "$VENV" ]]; then
  echo "缺少虚拟环境: $VENV"
  exit 1
fi

N_CTX=4096
N_THREADS="${N_THREADS:-6}"
ALIAS="qwen2.5:3b"
if [[ -f "$RUNTIME" ]]; then
  # 傻瓜式：从控制台「参数」页写入的 local-runtime.json 读取
  N_CTX="$(python3 -c "import json;print(json.load(open('$RUNTIME')).get('n_ctx',4096))")"
  N_THREADS="$(python3 -c "import json;print(json.load(open('$RUNTIME')).get('n_threads',6))")"
  ALIAS="$(python3 -c "import json;print(json.load(open('$RUNTIME')).get('model_alias','qwen2.5:3b'))")"
fi

# shellcheck disable=SC1091
source "$VENV/bin/activate"
echo "Starting Qwen @ :8000 (n_ctx=$N_CTX n_threads=$N_THREADS alias=$ALIAS)"
exec python -m llama_cpp.server \
  --model "$MODEL" \
  --model_alias "$ALIAS" \
  --host 127.0.0.1 \
  --port 8000 \
  --n_ctx "$N_CTX" \
  --n_threads "$N_THREADS" \
  --chat_format chatml
