
export function registerCommands(bot) {
  bot.command("start", (ctx) =>
    ctx.reply(
      "Привет! 👋\n\nДобро пожаловать в FocusOnMeapps!\n\nНажимай на кнопку «Открыть», которая находится в боте, и начинай становиться лучше уже сегодня! 🚀"
    )
  )
}
