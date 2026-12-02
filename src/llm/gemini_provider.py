"""Gemini adapter for the intake failover router."""
import time
from urllib.error import HTTPError, URLError

from src.database.postgres import settings
from src.services.workflow_chat import gemini_text

from .base import AuthError, BadRequestError, LLMError, LLMProvider, LLMResult, RateLimitError, ServerError
from .base import TimeoutError as LLMTimeoutError


class GeminiProvider(LLMProvider):
    name = "gemini"

    def is_configured(self) -> bool:
        config = settings()
        return any((config.get(name) or "").strip()
                   for name in ("GEMINI_API_KEY", "GEMINI_FALLBACK_API_KEY"))

    def generate(self, prompt: str, system: str = "", max_tokens: int = 1024,
                 temperature: float = 0.3, timeout: float = 6.0) -> LLMResult:
        model_name = settings().get("GEMINI_MODEL") or "gemini-3.5-flash-lite"
        full_prompt = f"{system}\n\n{prompt}" if system else prompt
        start = time.monotonic()
        try:
            text = gemini_text(
                full_prompt, model_name=model_name, timeout=timeout,
                generation_config={"maxOutputTokens": max_tokens, "temperature": temperature},
            )
        except HTTPError as error:
            if error.code == 429:
                raise RateLimitError("Gemini rate limit", provider=self.name, retry_after=60.0) from error
            if error.code in (401, 403):
                raise AuthError("Gemini authentication failed", provider=self.name) from error
            if error.code >= 500:
                raise ServerError("Gemini service error", provider=self.name) from error
            raise BadRequestError(f"Gemini returned HTTP {error.code}", provider=self.name) from error
        except TimeoutError as error:
            raise LLMTimeoutError("Gemini request timed out", provider=self.name) from error
        except URLError as error:
            if isinstance(error.reason, TimeoutError):
                raise LLMTimeoutError("Gemini request timed out", provider=self.name) from error
            raise ServerError("Gemini connection failed", provider=self.name) from error
        except ValueError as error:
            raise LLMError(str(error), provider=self.name) from error
        return LLMResult(text=text, provider=self.name, model=model_name, latency_ms=(time.monotonic() - start) * 1000)
