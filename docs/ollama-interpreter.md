# Local story interpretation with Ollama

The explicit scenario format remains the most predictable input. For ordinary free-form Persian or English story text, use the optional local Ollama interpreter:

```bash
node src/cli.js interpret story.txt --model qwen2.5:3b
```

It sends the story to the local Ollama endpoint at `http://127.0.0.1:11434`, requests JSON output, and validates every character reference and dialogue attribution before compiling the plan. It does not call a hosted AI API.

The same option can be used with `prepare` or `build`:

```bash
node src/cli.js prepare story.txt --project character.obone --ollama
node src/cli.js build story.txt --project character.obone --ollama
```

Options:
- `--model`: model name (default `qwen2.5:3b`).
- `--ollama-url`: local Ollama base URL (default `http://127.0.0.1:11434`).

The interpreter uses a small context window and low temperature. It is an optional language-to-structure step, not a general chatbot. Its output is still validated deterministically; undeclared speakers, missing characters, empty beats and invalid durations are rejected. The interpreter never substitutes an idle animation for missing dialogue motion.
