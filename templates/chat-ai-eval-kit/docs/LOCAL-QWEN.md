# 本地 Qwen2.5-3B 使用说明

本机已用 **llama-cpp-python** 托管免费轻量模型（GGUF），对评测台暴露 OpenAI 兼容接口。

> 因当前环境访问 GitHub/Ollama 安装包不稳定，未使用 Ollama，效果等价：控制台仍选「OpenAI 兼容」。

## 启动本地模型服务

```bash
cd templates/chat-ai-eval-kit
./scripts/start-local-qwen.sh
```

- 地址：`http://127.0.0.1:8000/v1`
- 模型名：`qwen2.5:3b`
- 权重：`models/qwen2.5-3b-instruct-q4_k_m.gguf`（约 2GB，已 gitignore）

## 对接评测台

1. 先启动上面的模型服务  
2. 再启动控制台：`npm run console` → http://127.0.0.1:8787  
3. **模型**页应有「本地 Qwen2.5-3B」（Base=`http://127.0.0.1:8000/v1`，Key 占位 `local`）  
4. 勾选「参与评测」→ **试聊** → **评测·冒烟**

## 一键自检

```bash
curl -s http://127.0.0.1:8000/v1/models
curl -s http://127.0.0.1:8787/api/playground \
  -H 'Content-Type: application/json' \
  -d '{"query":"你好","providerIds":["local-qwen3b"]}'
```
