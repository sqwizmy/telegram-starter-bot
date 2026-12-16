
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
const ACTIVE_DAYS = 7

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
// HELPERS
// ==============================

function getInternalId(user) {
  return user.registrationId ?? user.internalId ?? 0
}

function findUserByInternalId(users, internalId) {
  return Object.entries(users).find(
    ([telegramId, user]) =>
      String(getInternalId(user)) === String(internalId)
  )
}

function formatDate(date) {
  if (!date) return "Неизвестно"

  return new Date(date).toLocaleString("ru-RU")
}

function getActiveUsers(users) {
  const limit = Date.now() - ACTIVE_DAYS * 24 * 60 * 60 * 1000

  return Object.entries(users).filter(
    ([, user]) =>
      user.lastActivityAt &&
      new Date(user.lastActivityAt).getTime() >= limit
  )
}

function getRecentUsers(users, field) {
  return Object.entries(users)
    .filter(([, user]) => user[field])
    .sort(
      (a, b) =>
        new Date(b[1][field]).getTime() -
        new Date(a[1][field]).getTime()
    )
    .slice(0, 5)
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
// USER ACTIVITY
// ==============================

function updateUserActivity(ctx) {
  if (!ctx.from) return

  const telegramId = String(ctx.from.id)
  const users = loadUsers()

  if (!users[telegramId]) return

  users[telegramId].lastActivityAt = new Date().toISOString()

  saveUsers(users)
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

    user.lastActivityAt = new Date().toISOString()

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

  const now = new Date().toISOString()

  users[telegramId] = {
    registrationId: nextId,
    registrationDate: now,
    lastActivityAt: now,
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
// OWNER REFERRAL NOTIFICATION
// ==============================

async function notifyOwnerAboutReferral(bot, ctx, referrerId, users) {
  const newUserId = String(ctx.from.id)
  const newUser = users[newUserId]
  const referrer = users[referrerId]

  if (!newUser || !referrer) return

  const newUserInternalId = getInternalId(newUser)
  const referrerInternalId = getInternalId(referrer)

  const username = ctx.from.username
    ? `@${ctx.from.username}`
    : "Не указан"

  const referrerName = referrer.firstName || "Пользователь"

  try {
    await bot.api.sendMessage(
      Number(OWNER_ID),
      `🆕 НОВАЯ РЕГИСТРАЦИЯ ПО РЕФЕРАЛЬНОЙ ССЫЛКЕ

👤 Новый пользователь: ${newUser.firstName}
🔗 Никнейм: ${username}
🆔 Telegram ID: ${newUserId}
🔢 ID в боте: #${newUserInternalId}

👥 Пригласил: ${referrerName}
🆔 Telegram ID пригласившего: ${referrerId}
🔢 ID пригласившего в боте: #${referrerInternalId}

📅 Дата: ${formatDate(newUser.registrationDate)}`
    )
  } catch (error) {
    console.error("Не удалось уведомить создателя:", error)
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
    .text("🕒 Последние заходы", "admin_recent")
    .row()
    .text("📊 Последняя активность", "admin_activity")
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
// ADMIN PANEL TEXT
// ==============================

function getAdminPanelText(users) {
  const total = Object.keys(users).length
  const active = getActiveUsers(users).length

  return `⚙️ АДМИН-ПАНЕЛЬ

👥 Всего пользователей: ${total}
🟢 Активных за ${ACTIVE_DAYS} дней: ${active}`
}

// ==============================
// PROFILE VIEW
// ==============================

function getPlayerProfile(telegramId, user) {
  const referrals = Object.values(loadUsers()).filter(
    item => item.referredBy === telegramId
  ).length

  return `👤 ПРОФИЛЬ ИГРОКА

📝 Имя: ${user.firstName || "Не указано"}

🆔 Telegram ID: ${telegramId}
🔢 ID в FocusOnMe: #${getInternalId(user)}

📅 Дата регистрации: ${formatDate(user.registrationDate)}
🕒 Последняя активность: ${formatDate(user.lastActivityAt)}

👥 Приглашено: ${referrals}
⚙️ Роль: ${user.role === "admin" ? "Администратор" : "Пользователь"}

━━━━━━━━━━━━━━
🚀 FocusOnMeapps`
}

// ==============================
// COMMANDS
// ==============================

export function registerCommands(bot) {

  const awaitingBroadcast = new Set()
  const pendingBroadcast = new Map()

  // Обновление последней активности зарегистрированных пользователей
  bot.use(async (ctx, next) => {
    try {
      updateUserActivity(ctx)
    } catch (error) {
      console.error("Ошибка обновления активности:", error)
    }

    await next()
  })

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
      await notifyOwnerAboutReferral(
        bot,
        ctx,
        result.referrer,
        result.users
      )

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
  // ADMIN PLAYER PROFILE
  // ==============================

  bot.command("prof", (ctx) => {
    if (!isStaff(ctx.from.id)) {
      return ctx.reply("⛔ У тебя нет доступа к этой команде.")
    }

    const internalId = String(ctx.match || "")
      .trim()
      .replace(/^#/, "")

    if (!internalId || !/^\d+$/.test(internalId)) {
      return ctx.reply("Использование: /prof ID")
    }

    const users = loadUsers()
    const found = findUserByInternalId(users, internalId)

    if (!found) {
      return ctx.reply("Пользователь с таким ID не найден.")
    }

    const [telegramId, user] = found

    return ctx.reply(
      getPlayerProfile(telegramId, user)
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
  // SET ADMIN BY INTERNAL ID
  // ==============================

  bot.command("setadmin", async (ctx) => {
    if (!isCreator(ctx.from.id)) {
      return ctx.reply("⛔ Эта команда доступна только создателю.")
    }

    const targetId = String(ctx.match || "")
      .trim()
      .replace(/^#/, "")

    if (!targetId || !/^\d+$/.test(targetId)) {
      return ctx.reply("Использование: /setadmin ID_БОТА")
    }

    const users = loadUsers()
    const found = findUserByInternalId(users, targetId)

    if (!found) {
      return ctx.reply("Пользователь не найден в базе бота.")
    }

    const [telegramId] = found

    if (telegramId === OWNER_ID) {
      return ctx.reply("Создатель уже имеет максимальные права.")
    }

    users[telegramId].role = "admin"
    saveUsers(users)

    return ctx.reply(
      `✅ Пользователь #${targetId} назначен администратором.`
    )
  })

  // ==============================
  // REMOVE ADMIN BY INTERNAL ID
  // ==============================

  bot.command("removeadmin", async (ctx) => {
    if (!isCreator(ctx.from.id)) {
      return ctx.reply("⛔ Эта команда доступна только создателю.")
    }

    const targetId = String(ctx.match || "")
      .trim()
      .replace(/^#/, "")

    if (!targetId || !/^\d+$/.test(targetId)) {
      return ctx.reply("Использование: /removeadmin ID_БОТА")
    }

    const users = loadUsers()
    const found = findUserByInternalId(users, targetId)

    if (!found) {
      return ctx.reply("Пользователь не найден в базе бота.")
    }

    const [telegramId] = found

    if (telegramId === OWNER_ID) {
      return ctx.reply("Нельзя снять права создателя.")
    }

    users[telegramId].role = "user"
    saveUsers(users)

    return ctx.reply(
      `✅ Права администратора сняты с пользователя #${targetId}.`
    )
  })

  // ==============================
  // ADMIN PANEL
  // ==============================

  bot.command("admin", async (ctx) => {
    if (!isStaff(ctx.from.id)) {
      return ctx.reply("⛔ У тебя нет доступа к админ-панели.")
    }

    const users = loadUsers()

    return ctx.reply(
      getAdminPanelText(users),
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
      const users = loadUsers()

      return ctx.editMessageText(
        getAdminPanelText(users),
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

    // Последние 5 регистраций
    if (data === "admin_recent") {
      const users = loadUsers()
      const recent = getRecentUsers(users, "registrationDate")

      let text = "🕒 ПОСЛЕДНИЕ 5 ЗАХОДОВ\n\n"

      if (recent.length === 0) {
        text += "Пользователей пока нет."
      } else {
        recent.forEach(([telegramId, user], index) => {
          text += `${index + 1}. ${user.firstName || "Пользователь"} (#${getInternalId(user)})\n`
          text += `📅 ${formatDate(user.registrationDate)}\n`
          text += `🆔 ${telegramId}\n\n`
        })
      }

      return ctx.editMessageText(
        text,
        { reply_markup: backKeyboard() }
      )
    }

    // Последние 5 активных пользователей
    if (data === "admin_activity") {
      const users = loadUsers()
      const recent = getRecentUsers(users, "lastActivityAt")

      let text = `📊 ПОСЛЕДНЯЯ АКТИВНОСТЬ\n\n🟢 Активных за ${ACTIVE_DAYS} дней: ${getActiveUsers(users).length}\n\n`

      if (recent.length === 0) {
        text += "Активности пока нет."
      } else {
        recent.forEach(([telegramId, user], index) => {
          text += `${index + 1}. ${user.firstName || "Пользователь"} (#${getInternalId(user)})\n`
          text += `🕒 ${formatDate(user.lastActivityAt)}\n`
          text += `🆔 ${telegramId}\n\n`
        })
      }

      return ctx.editMessageText(
        text,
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
        "⚙️ УПРАВЛЕНИЕ РОЛЯМИ\n\nНазначение: /setadmin ID_БОТА\nСнятие: /removeadmin ID_БОТА",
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
