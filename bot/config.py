"""
Конфигурация бота: чтение переменных окружения из .env
"""
import os
from dataclasses import dataclass

from dotenv import load_dotenv

load_dotenv()


@dataclass(frozen=True)
class Config:
    bot_token: str
    webapp_url: str
    db_path: str


def load_config() -> Config:
    token = os.getenv("BOT_TOKEN")
    webapp_url = os.getenv("WEBAPP_URL")
    db_path = os.getenv("DB_PATH", "battleship.db")

    if not token:
        raise RuntimeError(
            "BOT_TOKEN не задан. Скопируйте .env.example в .env и укажите токен, "
            "полученный у @BotFather."
        )
    if not webapp_url:
        raise RuntimeError(
            "WEBAPP_URL не задан. Укажите HTTPS-адрес, по которому доступна папка webapp/ "
            "(см. README.md, раздел «Развёртывание WebApp»)."
        )
    if not webapp_url.startswith("https://"):
        raise RuntimeError(
            "WEBAPP_URL должен начинаться с https:// — Telegram WebApp работает только "
            "по защищённому соединению."
        )

    return Config(bot_token=token, webapp_url=webapp_url, db_path=db_path)
