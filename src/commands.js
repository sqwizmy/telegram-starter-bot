
import { InlineKeyboard } from "grammy"
import fs from "node:fs"
import path from "node:path"

// ==============================
// НАСТРОЙКИ
// ==============================

const OWNER_ID = "6660926460"

const REFERRAL_TARGET = 5
const PROMO_CODE = "SPASIBOZA5LUDEY"

const DB_PATH = path.join(process.cwd(), "users.json")

// ==============================
// РЕГИСТРАЦИЯ КОМАНД
// ==============================

export function registerCommands(bot) {

  // ==============================
  // БАЗА ДАННЫХ
  // ==============================

  function loadUsers() {
    try {
      if (!fs.existsSync(DB_PATH)) {
        fs.writeFileSync(DB_PATH, "{}", "utf8")
      }

      return JSON.parse(fs.readFileSync(DB_PATH, "utf8"))
    } catch (error) {
      console.error("Ошибка чтения users.json:", error)
      throw error
    }
  }

  function saveUsers(users) {
    fs.writeFileSync(
      DB_PATH,
      JSON.stringify(users, null, 2),
      "utf8"
    )
  }

  function getNextInternalId(users) {
    return Object.values(users).reduce((max, user) => {
      return Math.max(max, Number(user.internalId ?? -1))
    }, -1) + 1
  }

  // ==============================
  // РОЛИ
  // ==============================

  function getRole(userId) {
    const id = String(userId)

    if (id === OWNER_ID) return "owner"

    const users = loadUsers()

    return users[id]?.role === "admin" ? "admin" : "user"
  }

  function isStaff(userId) {
    const role = getRole(userId)
    return role === "owner" || role === "admin"
  }

  function isCreator(userId) {
    return String(userId) === OWNER_ID
  }

  // ==============================
  // РЕГИСТРАЦИЯ
  // ==============================

  function registerUser(ctx) {
    const users = loadUsers()
    const id = String(ctx.from.id)

    if (users[id]) {
      users[id].firstName = ctx.from.first_name || ""
      users[id].lastName = ctx.from.last_name || ""
      users[id].username = ctx.from.username || ""
      users[id].languageCode = ctx.from.language_code || "unknown"

      saveUsers(users)
      return false
    }

    const startPayload = ctx.match?.toString() || ""
    let referrerId = null

    if (startPayload.startsWith("ref_")) {
      const possibleReferrer = startPayload.slice(4)

      if (
        users[possibleReferrer] &&
        possibleReferrer !== id
      ) {
        referrerId = possibleReferrer
      }
    }

    users[id] = {
      internalId: getNextInternalId(users),
      telegramId: id,
      firstName: ctx.from.first_name || "",
      lastName: ctx.from.last_name || "",
      username: ctx.from.username || "",
      languageCode: ctx.from.language_code || "unknown",
      registrationDate: new Date().toISOString(),
      role: "user",
      referrals: [],
      referredBy: referrerId,
      promoReceived: false
    }

    if (referrerId) {
      users[referrerId].referrals ||= []
      users[referrerId].referrals.push(id)
    }

    saveUsers(users)

    return true
  }

  // ==============================
  // РЕФЕРАЛЬНАЯ НАГРАДА
  // ==============================

  async function checkReferralReward(userId) {
    const users = loadUsers()
    const user = users[String(userId)]

    if (!user || user.promoReceived) return

    const referrals = user.referrals?.length || 0

    if (referrals >= REFERRAL_TARGET) {
      user.promoReceived = true
      saveUsers(users)

      try {
        await bot.api.sendMessage(
          Number(userId),
          `🎉 Поздравляем!\n\nТы пригласил 5 человек!\n\nТвой промокод для игры «Из Грязи в Князи»:\n\n${PROMO_CODE}`
        )
      } catch (error) {
        console.error("Не удалось отправить промокод:", error)
      }
    }
  }

  // ==============================
  // КЛАВИАТУРЫ
  // ==============================

  function mainKeyboard() {
    return new InlineKeyboard()
      .url("🚀 Открыть", "https://t.me/")
  }

  function adminKeyboard() {
    return new InlineKeyboard()
      .text("👥 Пользователи", "admin_users")
      .row()
      .text("📢 Рассылка", "admin_broadcast")
      .row()
      .text("🏆 Топ игроков", "admin_top")
      .row()
      .text("🎯 Рефералы", "admin_referrals")
      .row()
      .text("⚙️ Управление ролями", "admin_roles")
  }

  function backKeyboard() {
    return new InlineKeyboard()
      .text("⬅️ Назад", "admin_back")
  }

  function broadcastConfirmKeyboard() {
    return new InlineKeyboard()
      .text("✅ Отправить", "broadcast_confirm")
      .text("❌ Отмена", "broadcast_cancel")
  }

  // ==============================
  // ВРЕМЕННЫЕ ДАННЫЕ
  // ==============================

  const awaitingBroadcast = new Set()
  const pendingBroadcast = new Map()

  // ==============================
  // START
  // ==============================

  bot.command("start", async (ctx) => {
    const isNew = registerUser(ctx)

    if (isNew) {
      await ctx.reply(
        "Привет! 👋\n\nДобро пожаловать в FocusOnMeapps!\n\nНажимай на кнопку «Открыть», которая находится в боте, и начинай становиться лучше уже сегодня! 🚀",
        { reply_markup: mainKeyboard() }
      )
    } else {
      await ctx.reply(
        "С возвращением! 👋\n\nРад видеть тебя снова в FocusOnMeapps!",
        { reply_markup: mainKeyboard() }
      )
    }

    if (isNew) {
      const users = loadUsers()

      for (const referrerId of Object.keys(users)) {
        if (users[referrerId].referrals?.includes(String(ctx.from.id))) {
          await checkReferralReward(referrerId)
          break
        }
      }
    }
  })

  // ==============================
  // ПРОФИЛЬ
  // ==============================

  bot.command("profile", async (ctx) => {
    const users = loadUsers()
    const user = users[String(ctx.from.id)]

    if (!user) {
      return ctx.reply("Сначала зарегистрируйся командой /start")
    }

    const name = [user.firstName, user.lastName]
      .filter(Boolean)
      .join(" ") || "Не указано"

    const username = user.username
      ? `@${user.username}`
      : "Не указан"

    const role = getRole(ctx.from.id)

    const roleText = {
      owner: "👑 Создатель",
      admin: "🛡 Администратор",
      user: "👤 Пользователь"
    }[role]

    await ctx.reply(
      `👤 ТВОЙ ПРОФИЛЬ\n\n` +
      `Имя: ${name}\n` +
      `Username: ${username}\n` +
      `Telegram ID: ${user.telegramId}\n` +
      `Внутренний ID: #${user.internalId}\n` +
      `Дата регистрации: ${new Date(user.registrationDate).toLocaleDateString("ru-RU")}\n` +
      `Язык: ${user.languageCode}\n` +
      `Статус: ${roleText}`
    )
  })

  // ==============================
  // РЕФЕРАЛЬНАЯ ССЫЛКА
  // ==============================

  bot.command("ref", async (ctx) => {
    const users = loadUsers()
    const user = users[String(ctx.from.id)]

    if (!user) {
      return ctx.reply("Сначала зарегистрируйся командой /start")
    }

    const me = await bot.api.getMe()

    const link = `https://t.me/${me.username}?start=ref_${ctx.from.id}`

    await ctx.reply(
      `🎯 ТВОЯ РЕФЕРАЛЬНАЯ ССЫЛКА\n\n${link}\n\nПригласи 5 человек и получи промокод!`
    )
  })

  // ==============================
  // СТАТИСТИКА РЕФЕРАЛОВ
  // ==============================

  bot.command("refstats", async (ctx) => {
    const users = loadUsers()
    const user = users[String(ctx.from.id)]

    if (!user) {
      return ctx.reply("Сначала зарегистрируйся командой /start")
    }

    const count = user.referrals?.length || 0
    const remaining = Math.max(0, REFERRAL_TARGET - count)

    await ctx.reply(
      `🎯 ТВОЯ РЕФЕРАЛЬНАЯ СТАТИСТИКА\n\n` +
      `Приглашено: ${count}\n` +
      `До награды осталось: ${remaining}\n\n` +
      (user.promoReceived
        ? `🎁 Промокод уже получен: ${PROMO_CODE}`
        : "Продолжай приглашать друзей!")
    )
  })

  // ==============================
  // ТОП
  // ==============================

  bot.command("top", async (ctx) => {
    const users = loadUsers()

    const top = Object.values(users)
      .sort((a, b) =>
        (b.referrals?.length || 0) -
        (a.referrals?.length || 0)
      )
      .slice(0, 10)

    if (!top.length) {
      return ctx.reply("Пока пользователей нет.")
    }

    let text = "🏆 ТОП-10 ПО РЕФЕРАЛАМ\n\n"

    top.forEach((user, index) => {
      const name = user.firstName || "Пользователь"
      const count = user.referrals?.length || 0

      text += `${index + 1}. ${name} — ${count} приглашений\n`
    })

    await ctx.reply(text)
  })

  // ==============================
  // ОБЩАЯ СТАТИСТИКА
  // ==============================

  bot.command("stats", async (ctx) => {
    const users = loadUsers()

    await ctx.reply(
      `📊 СТАТИСТИКА БОТА\n\nВсего пользователей: ${Object.keys(users).length}`
    )
  })

  // ==============================
  // НАЗНАЧЕНИЕ АДМИНИСТРАТОРА
  // ==============================

  bot.command("setadmin", async (ctx) => {
    if (!isCreator(ctx.from.id)) {
      return ctx.reply("⛔ Эта команда доступна только создателю.")
    }

    const targetId = ctx.message.text.split(" ")[1]

    if (!targetId || !/^\d+$/.test(targetId)) {
      return ctx.reply("Использование: /setadmin TELEGRAM_ID")
    }

    const users = loadUsers()

    if (!users[targetId]) {
      return ctx.reply("Пользователь не найден в базе бота.")
    }

    if (targetId === OWNER_ID) {
      return ctx.reply("Создатель уже имеет максимальные права.")
    }

    users[targetId].role = "admin"
    saveUsers(users)

    await ctx.reply(`✅ Пользователь ${targetId} назначен администратором.`)
  })

  // ==============================
  // СНЯТИЕ АДМИНИСТРАТОРА
  // ==============================

  bot.command("removeadmin", async (ctx) => {
    if (!isCreator(ctx.from.id)) {
      return ctx.reply("⛔ Эта команда доступна только создателю.")
    }

    const targetId = ctx.message.text.split(" ")[1]

    if (!targetId || !/^\d+$/.test(targetId)) {
      return ctx.reply("Использование: /removeadmin TELEGRAM_ID")
    }

    const users = loadUsers()

    if (!users[targetId]) {
      return ctx.reply("Пользователь не найден в базе бота.")
    }

    if (targetId === OWNER_ID) {
      return ctx.reply("Нельзя снять права создателя.")
    }

    users[targetId].role = "user"
    saveUsers(users)

    await ctx.reply(`✅ Права администратора сняты с ${targetId}.`)
  })

  // ==============================
  // АДМИН-ПАНЕЛЬ
  // ==============================

  bot.command("admin", async (ctx) => {
    if (!isStaff(ctx.from.id)) {
      return ctx.reply("⛔ У тебя нет доступа к админ-панели.")
    }

    await ctx.reply(
      "⚙️ АДМИН-ПАНЕЛЬ",
      { reply_markup: adminKeyboard() }
    )
  })

  // ==============================
  // ПОДТВЕРЖДЕНИЕ РАССЫЛКИ
  // ==============================

  bot.callbackQuery("broadcast_confirm", async (ctx) => {
    if (!isStaff(ctx.from.id)) {
      return ctx.answerCallbackQuery({
        text: "Нет доступа."
      })
    }

    const senderId = String(ctx.from.id)
    const message = pendingBroadcast.get(senderId)

    if (!message) {
      return ctx.answerCallbackQuery({
        text: "Сообщение не найдено."
      })
    }

    pendingBroadcast.delete(senderId)

    await ctx.answerCallbackQuery({
      text: "Рассылка запущена!"
    })

    await ctx.editMessageText("📢 Рассылка началась...")

    const users = loadUsers()
    const recipients = Object.keys(users)
      .filter(userId => userId !== OWNER_ID)

    let success = 0
    let failed = 0

    for (const userId of recipients) {
      try {
        await bot.api.sendMessage(
          Number(userId),
          message
        )

        success++
      } catch (error) {
        failed++
        console.error(`Ошибка отправки пользователю ${userId}:`, error)
      }

      await new Promise(resolve => setTimeout(resolve, 50))
    }

    await ctx.reply(
      `✅ РАССЫЛКА ЗАВЕРШЕНА\n\n` +
      `Получателей: ${recipients.length}\n` +
      `Успешно: ${success}\n` +
      `Ошибок: ${failed}`
    )
  })

  // ==============================
  // ОТМЕНА РАССЫЛКИ
  // ==============================

  bot.callbackQuery("broadcast_cancel", async (ctx) => {
    pendingBroadcast.delete(String(ctx.from.id))
    awaitingBroadcast.delete(String(ctx.from.id))

    await ctx.answerCallbackQuery({
      text: "Рассылка отменена."
    })

    await ctx.editMessageText("❌ Рассылка отменена.")
  })

  // ==============================
  // ОБЩИЙ CALLBACK HANDLER
  // ==============================

  bot.on("callback_query:data", async (ctx) => {
    const data = ctx.callbackQuery.data

    if (
      !data.startsWith("admin_") &&
      !data.startsWith("broadcast_")
    ) {
      return
    }

    if (!isStaff(ctx.from.id)) {
      return ctx.answerCallbackQuery({
        text: "⛔ Нет доступа."
      })
    }

    await ctx.answerCallbackQuery()

    if (data === "admin_back") {
      return ctx.editMessageText(
        "⚙️ АДМИН-ПАНЕЛЬ",
        { reply_markup: adminKeyboard() }
      )
    }

    if (data === "admin_users") {
      const users = loadUsers()

      return ctx.editMessageText(
        `👥 Пользователей: ${Object.keys(users).length}`,
        { reply_markup: backKeyboard() }
      )
    }

    if (data === "admin_top") {
      const users = loadUsers()

      const top = Object.values(users)
        .sort((a, b) =>
          (b.referrals?.length || 0) -
          (a.referrals?.length || 0)
        )
        .slice(0, 10)

      let text = "🏆 ТОП ИГРОКОВ\n\n"

      top.forEach((user, index) => {
        text += `${index + 1}. ${user.firstName || "Пользователь"} — ${user.referrals?.length || 0}\n`
      })

      return ctx.editMessageText(
        text,
        { reply_markup: backKeyboard() }
      )
    }

    if (data === "admin_referrals") {
      const users = loadUsers()

      const total = Object.values(users).reduce(
        (sum, user) => sum + (user.referrals?.length || 0),
        0
      )

      return ctx.editMessageText(
        `🎯 ВСЕГО ПРИГЛАШЕНИЙ: ${total}`,
        { reply_markup: backKeyboard() }
      )
    }

    if (data === "admin_roles") {
      if (!isCreator(ctx.from.id)) {
        return ctx.editMessageText(
          "⛔ Управлять ролями может только создатель.",
          { reply_markup: backKeyboard() }
        )
      }

      return ctx.editMessageText(
        "⚙️ УПРАВЛЕНИЕ РОЛЯМИ\n\nНазначение: /setadmin TELEGRAM_ID\nСнятие: /removeadmin TELEGRAM_ID",
        { reply_markup: backKeyboard() }
      )
    }

    if (data === "admin_broadcast") {
      awaitingBroadcast.add(String(ctx.from.id))

      return ctx.editMessageText(
        "📢 Отправь следующим сообщением текст рассылки.\n\nДля отмены используй /cancel."
      )
    }
  })

  // ==============================
  // ПОЛУЧЕНИЕ ТЕКСТА РАССЫЛКИ
  // ==============================

  bot.on("message:text", async (ctx) => {
    const senderId = String(ctx.from.id)

    if (!awaitingBroadcast.has(senderId)) return

    if (!isStaff(ctx.from.id)) {
      awaitingBroadcast.delete(senderId)
      return ctx.reply("⛔ Нет доступа.")
    }

    const message = ctx.message.text

    if (message === "/cancel") {
      awaitingBroadcast.delete(senderId)
      return ctx.reply("❌ Создание рассылки отменено.")
    }

    awaitingBroadcast.delete(senderId)
    pendingBroadcast.set(senderId, message)

    await ctx.reply(
      `👀 ПРЕДПРОСМОТР РАССЫЛКИ\n\n${message}\n\nОтправить всем пользователям?`,
      { reply_markup: broadcastConfirmKeyboard() }
    )
  })

  console.log("[commands] FocusOnMeapps команды зарегистрированы.")
}
