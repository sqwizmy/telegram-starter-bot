
import { InlineKeyboard } from "grammy"
import fs from "node:fs"
import path from "node:path"

// ==============================
// CONFIGURATION
// ==============================

const DB_PATH = path.join(process.cwd(), "users.json")

const OWNER_ID = "6660926460"
const REFERRAL_TARGET = 5
const PROMO_CODE = "SPASIBOZA5LUDEY"

// ==============================
// DATABASE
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

// ==============================
// ROLES
// ==============================

function getRole(userId) {
  const id = String(userId)

  if (id === OWNER_ID) return "owner"

  const users = loadUsers()

  return users[id]?.role === "admin" ? "admin" : "user"
}

function isCreator(userId) {
  return String(userId) === OWNER_ID
}

function isStaff(userId) {
  const role = getRole(userId)
  return role === "owner" || role === "admin"
}

// ==============================
// USER REGISTRATION
// ==============================

function registerUser(ctx, referralId = null) {
  const users = loadUsers()
  const telegramId = String(ctx.from.id)

  if (users[telegramId]) {
    const user = users[telegramId]

    // Поддержка пользователей из старой базы
    if (user.registrationId === undefined) {
      user.registrationId = user.internalId ?? 0
    }

    if (!user.registrationDate) {
      user.registrationDate = new Date().toISOString()
    }

    if (!user.firstName) {
      user.firstName = ctx.from.first_name || "Пользователь"
    }

    if (!user.role) {
      user.role = "user"
    }

    saveUsers(users)

    return {
      user,
      isNew: false,
      referrer: null,
      users
    }
  }

  const nextId = Object.values(users).reduce(
    (max, user) =>
      Math.max(max, user.registrationId ?? user.internalId ?? -1),
    -1
  ) + 1

  let referrer = null

  if (
    referralId &&
    referralId !== telegramId &&
    users[referralId] &&
    !ctx.from.is_bot
  ) {
    referrer = referralId
  }

  users[telegramId] = {
    registrationId: nextId,
    registrationDate: new Date().toISOString(),
    firstName: ctx.from.first_name || "Пользователь",
    referredBy: referrer,
    rewardClaimed: false,
    role: "user"
  }

  saveUsers(users)

  return {
    user: users[telegramId],
    isNew: true,
    referrer,
    users
  }
}

// ==============================
// REFERRAL REWARD
// ==============================

async function checkReferralReward(bot, users, referrerId) {
  if (!referrerId || !users[referrerId]) return

  const referrer = users[referrerId]

  if (referrer.rewardClaimed || referrer.promoReceived) return

  const invited = Object.values(users).filter(
    user => user.referredBy === referrerId
  ).length

  if (invited >= REFERRAL_TARGET) {
    try {
      await bot.api.sendMessage(
        Number(referrerId),
        `🎉 ПОЗДРАВЛЯЕМ!

Ты пригласил 5 человек в FocusOnMeapps!

🏆 ТВОЯ НАГРАДА:

🎁 Твой промокод:
${PROMO_CODE}

💎 Используй его в игре «Из Грязи в Князи»!

Спасибо, что развиваешь FocusOnMeapps вместе с нами! 🚀`
      )

      referrer.rewardClaimed = true
      saveUsers(users)

    } catch (error) {
      console.error("Не удалось отправить промокод:", error)
    }
  }
}

// ==============================
// ADMIN KEYBOARDS
// ==============================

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
// COMMANDS
// ==============================

export function registerCommands(bot) {

  const awaitingBroadcast = new Set()
  const pendingBroadcast = new Map()

  // ==============================
  // START
  // ==============================

  bot.command("start", async (ctx) => {
    const payload = String(ctx.match || "").trim()

    const referralId = payload.startsWith("ref_")
      ? payload.slice(4)
      : null

    const result = registerUser(ctx, referralId)

    if (result.isNew && result.referrer) {
      await checkReferralReward(
        bot,
        result.users,
        result.referrer
      )
    }

    return ctx.reply(
      `Привет! 👋

Добро пожаловать в FocusOnMeapps!

Нажимай на кнопку «Открыть», которая находится в боте, и начинай становиться лучше уже сегодня! 🚀`
    )
  })

  // ==============================
  // PROFILE
  // ==============================

  bot.command("profile", (ctx) => {
    const result = registerUser(ctx)
    const user = result.user
    const from = ctx.from

    const date = new Date(
      user.registrationDate
    ).toLocaleDateString("ru-RU")

    return ctx.reply(
      `👤 ТВОЙ ПРОФИЛЬ

📝 Имя: ${from.first_name || "Не указано"}
📝 Фамилия: ${from.last_name || "Не указана"}
🔗 Никнейм: ${from.username ? "@" + from.username : "Не указан"}

🆔 Telegram ID: ${from.id}
🔢 ID в FocusOnMe: #${user.registrationId}

📅 Дата регистрации: ${date}
🌐 Язык: ${from.language_code || "Не указан"}

⚙️ Статус: Активен 🟢

━━━━━━━━━━━━━━
🚀 FocusOnMeapps`
    )
  })

  // ==============================
  // REFERRAL LINK
  // ==============================

  bot.command("ref", async (ctx) => {
    registerUser(ctx)
    const userId = String(ctx.from.id)

    const me = await bot.api.getMe()

    const link =
      `https://t.me/${me.username}?start=ref_${userId}`

    const users = loadUsers()

    const invited = Object.values(users).filter(
      user => user.referredBy === userId
    ).length

    return ctx.reply(
      `🎁 РЕФЕРАЛЬНАЯ ПРОГРАММА

Приглашай друзей в FocusOnMeapps!

👥 Твоя цель — 5 приглашённых пользователей.

🏆 НАГРАДА:
Пригласи 5 человек по своей реферальной ссылке и получи промокод на денежный бонус в игре «Из Грязи в Князи»!

📊 Приглашено: ${invited}/5

🔗 ТВОЯ ССЫЛКА:
${link}

🚀 Приглашай друзей и забирай награду!`
    )
  })

  // ==============================
  // REFERRAL STATISTICS
  // ==============================

  bot.command("refstats", async (ctx) => {
    registerUser(ctx)

    const userId = String(ctx.from.id)
    const users = loadUsers()

    await checkReferralReward(bot, users, userId)

    const updatedUsers = loadUsers()
    const currentUser = updatedUsers[userId]

    const invited = Object.values(updatedUsers).filter(
      user => user.referredBy === userId
    ).length

    const remaining = Math.max(
      0,
      REFERRAL_TARGET - invited
    )

    const rewardClaimed =
      currentUser.rewardClaimed || currentUser.promoReceived

    return ctx.reply(
      `📊 ТВОЯ РЕФЕРАЛЬНАЯ СТАТИСТИКА

👥 Приглашено: ${invited}/5
🎯 Осталось пригласить: ${remaining}

${rewardClaimed
  ? "🏆 Промокод уже выдан!"
  : invited >= 5
    ? "🎁 Награда готова к выдаче!"
    : "🔥 Продолжай приглашать друзей!"}

━━━━━━━━━━━━━━
🚀 FocusOnMeapps`
    )
  })

  // ==============================
  // TOP 10
  // ==============================

  bot.command("top", (ctx) => {
    const users = loadUsers()

    const leaderboard = Object.entries(users).map(
      ([telegramId, user]) => ({
        name: user.firstName || "Пользователь",
        id: user.registrationId ?? user.internalId ?? 0,
        referrals: Object.values(users).filter(
          u => u.referredBy === telegramId
        ).length
      })
    )

    leaderboard.sort(
      (a, b) =>
        b.referrals - a.referrals ||
        a.id - b.id
    )

    const top = leaderboard
      .filter(user => user.referrals > 0)
      .slice(0, 10)

    if (top.length === 0) {
      return ctx.reply(
        "🏆 ТОП ПРИГЛАШЕНИЙ\n\nПока никто не пригласил друзей. Стань первым!"
      )
    }

    const list = top.map(
      (user, index) =>
        `${index + 1}. ${user.name} (#${user.id}) — ${user.referrals} приглашений`
    )

    return ctx.reply(
      `🏆 ТОП-10 ПОЛЬЗОВАТЕЛЕЙ

${list.join("\n")}

━━━━━━━━━━━━━━
🚀 FocusOnMeapps`
    )
  })

  // ==============================
  // TOTAL USERS
  // ==============================

  bot.command("stats", (ctx) => {
    const users = loadUsers()
    const total = Object.keys(users).length

    return ctx.reply(
      `📊 СТАТИСТИКА FOCUSONME

👥 Всего зарегистрировано пользователей: ${total}

━━━━━━━━━━━━━━
🚀 FocusOnMeapps`
    )
  })

  // ==============================
  // SET ADMIN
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

    return ctx.reply(
      `✅ Пользователь ${targetId} назначен администратором.`
    )
  })

  // ==============================
  // REMOVE ADMIN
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

    return ctx.reply(
      `✅ Права администратора сняты с ${targetId}.`
    )
  })

  // ==============================
  // ADMIN PANEL
  // ==============================

  bot.command("admin", async (ctx) => {
    if (!isStaff(ctx.from.id)) {
      return ctx.reply("⛔ У тебя нет доступа к админ-панели.")
    }

    return ctx.reply(
      "⚙️ АДМИН-ПАНЕЛЬ",
      { reply_markup: adminKeyboard() }
    )
  })

  // ==============================
  // BROADCAST CONFIRM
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
        console.error(
          `Ошибка отправки пользователю ${userId}:`,
          error
        )
      }

      await new Promise(resolve => setTimeout(resolve, 50))
    }

    await ctx.reply(
      `✅ РАССЫЛКА ЗАВЕРШЕНА

Получателей: ${recipients.length}
Успешно: ${success}
Ошибок: ${failed}`
    )
  })

  // ==============================
  // BROADCAST CANCEL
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
  // ADMIN CALLBACKS
  // ==============================

  bot.on("callback_query:data", async (ctx) => {
    const data = ctx.callbackQuery.data

    if (!data.startsWith("admin_")) {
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

      const top = Object.entries(users)
        .map(([telegramId, user]) => ({
          name: user.firstName || "Пользователь",
          referrals: Object.values(users).filter(
            u => u.referredBy === telegramId
          ).length
        }))
        .sort((a, b) => b.referrals - a.referrals)
        .slice(0, 10)

      let text = "🏆 ТОП ИГРОКОВ\n\n"

      top.forEach((user, index) => {
        text += `${index + 1}. ${user.name} — ${user.referrals}\n`
      })

      return ctx.editMessageText(
        text,
        { reply_markup: backKeyboard() }
      )
    }

    if (data === "admin_referrals") {
      const users = loadUsers()

      const total = Object.values(users).filter(
        user => user.referredBy
      ).length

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
  // BROADCAST TEXT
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

    return ctx.reply(
      `👀 ПРЕДПРОСМОТР РАССЫЛКИ

${message}

Отправить всем пользователям?`,
      { reply_markup: broadcastConfirmKeyboard() }
    )
  })

}
