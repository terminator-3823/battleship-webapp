"""
Обработчики сообщений бота.
"""
import json
import logging

from aiogram import Router, F
from aiogram.filters import CommandStart, Command
from aiogram.types import (
    Message,
    ReplyKeyboardMarkup,
    KeyboardButton,
    WebAppInfo,
)

from bot.config import Config
from bot.db import Database

logger = logging.getLogger(__name__)

router = Router()


def build_play_keyboard(webapp_url: str) -> ReplyKeyboardMarkup:
    return ReplyKeyboardMarkup(
        keyboard=[
            [KeyboardButton(text="🎮 Играть в Морской бой", web_app=WebAppInfo(url=webapp_url))]
        ],
        resize_keyboard=True,
    )


@router.message(CommandStart())
async def cmd_start(message: Message, config: Config) -> None:
    text = (
        "⚓ <b>Морской бой</b>\n\n"
        "Классическая игра против компьютера прямо в Telegram.\n\n"
        "Нажмите кнопку ниже, чтобы открыть игровое поле, расставить корабли "
        "и начать бой. Компьютер играет по алгоритму «поиск—добивание», "
        "так что лёгкой победы не обещаю.\n\n"
        "Команды:\n"
        "/play — открыть игру\n"
        "/stats — ваша статистика\n"
        "/help — правила игры"
    )
    await message.answer(text, reply_markup=build_play_keyboard(config.webapp_url))


@router.message(Command("play"))
async def cmd_play(message: Message, config: Config) -> None:
    await message.answer(
        "Открываю игровое поле ⚓",
        reply_markup=build_play_keyboard(config.webapp_url),
    )


@router.message(Command("help"))
async def cmd_help(message: Message) -> None:
    text = (
        "<b>Правила игры</b>\n\n"
        "Поле 10×10. Флот из 10 кораблей: один четырёхпалубный, два трёхпалубных, "
        "три двухпалубных и четыре однопалубных. Корабли нельзя ставить впритык "
        "друг к другу (в том числе по диагонали).\n\n"
        "Ходы делаются по очереди. Попадание даёт право на повторный выстрел, "
        "промах передаёт ход противнику. Побеждает тот, кто первым потопит весь "
        "флот соперника.\n\n"
        "В расстановке: выберите корабль в доке, укажите клетку на поле. "
        "Кнопка «Повернуть» (или клавиша R) меняет ориентацию. "
        "Кнопка «Случайно» расставляет флот автоматически."
    )
    await message.answer(text)


@router.message(Command("stats"))
async def cmd_stats(message: Message, db: Database) -> None:
    s = db.get_stats(message.from_user.id)
    if s.games_played == 0:
        await message.answer("Вы ещё не сыграли ни одной партии. Нажмите /play, чтобы начать.")
        return

    win_rate = round(s.wins / s.games_played * 100)
    fastest = f"{s.fastest_win_sec // 60:02d}:{s.fastest_win_sec % 60:02d}" if s.fastest_win_sec else "—"

    text = (
        "📊 <b>Ваша статистика</b>\n\n"
        f"Сыграно партий: <b>{s.games_played}</b>\n"
        f"Побед: <b>{s.wins}</b>  ·  Поражений: <b>{s.losses}</b>\n"
        f"Процент побед: <b>{win_rate}%</b>\n"
        f"Лучшая точность: <b>{s.best_accuracy}%</b>\n"
        f"Самая быстрая победа: <b>{fastest}</b>"
    )
    await message.answer(text)


@router.message(F.web_app_data)
async def on_webapp_data(message: Message, db: Database, config: Config) -> None:
    """Принимает результат партии, отправленный из WebApp через Telegram.WebApp.sendData()."""
    try:
        payload = json.loads(message.web_app_data.data)
    except (ValueError, AttributeError):
        logger.warning("Некорректные данные WebApp: %s", message.web_app_data.data)
        return

    result = payload.get("result")
    shots = int(payload.get("shots", 0))
    hits = int(payload.get("hits", 0))
    accuracy = int(payload.get("accuracy", 0))
    duration = int(payload.get("durationSec", 0))

    if result not in ("win", "lose"):
        return

    db.add_game(
        user_id=message.from_user.id,
        username=message.from_user.username,
        result=result,
        shots=shots,
        hits=hits,
        accuracy=accuracy,
        duration_sec=duration,
    )

    if result == "win":
        text = (
            f"🏆 <b>Победа!</b>\n\n"
            f"Выстрелов: {shots}  ·  Попаданий: {hits}  ·  Точность: {accuracy}%\n"
            f"Время боя: {duration // 60:02d}:{duration % 60:02d}\n\n"
            f"Отличная работа, капитан. Сыграть ещё раз — /play"
        )
    else:
        text = (
            f"💥 <b>Поражение</b>\n\n"
            f"Выстрелов: {shots}  ·  Попаданий: {hits}  ·  Точность: {accuracy}%\n"
            f"Время боя: {duration // 60:02d}:{duration % 60:02d}\n\n"
            f"Реванш? — /play"
        )

    await message.answer(text, reply_markup=build_play_keyboard(config.webapp_url))
