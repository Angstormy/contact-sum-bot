const { Telegraf } = require('telegraf');

// --- CRITICAL: Use environment variables for security
const telegramToken = '8297532871:AAF7gU08-9ZXDbz9vooaOJpYzIfD8sfs7Bw';
const bot = new Telegraf(telegramToken);

// In-memory data is volatile. Vercel functions are stateless.
// For production, this should be replaced with a database (e.g., Redis, MongoDB).
let userData = {};

// Helper functions (keep them as they are)
function isNumeric(value) {
    return !isNaN(parseFloat(value)) && isFinite(value);
}

function calculateTotal(sets, ratePerContact, deduction, groupSetCost, applyLimit, limitAmount, currencySymbol) {
    let validNumbers = [];
    let validNumbersAfterDeduction = [];
    let validSetsCount = 0;
    let invalidSetsCount = 0;
    let finalList = [];
    let expressionParts = [];
    let expressionPartsAfterDeduction = [];

    sets.forEach(set => {
        if (set.includes("✅")) {
            validSetsCount++;
            const numbersToSum = [...set.matchAll(/(\d+)\s*✅+/g)].map(match => parseInt(match[1]));
            const totalBeforeDeduction = numbersToSum.reduce((sum, num) => sum + num, 0);
            validNumbers.push(totalBeforeDeduction);

            let totalAfterDeduction = Math.max(totalBeforeDeduction - deduction, 0);
            if (applyLimit && totalAfterDeduction > limitAmount) {
                totalAfterDeduction = limitAmount;
            }
            validNumbersAfterDeduction.push(totalAfterDeduction);

            expressionParts.push(numbersToSum.length > 1 ? `(${numbersToSum.join('+')})` : numbersToSum[0]);
            expressionPartsAfterDeduction.push(totalAfterDeduction);

            const cleanedPrefix = set.split("✅")[0].trim();
            finalList.push(`${cleanedPrefix} - ${totalAfterDeduction} ✅`);
        } else if (set.includes("❌")) {
            invalidSetsCount++;
            finalList.push(set.trim());
        } else {
            finalList.push(set.trim());
        }
    });

    const totalContactsBefore = validNumbers.reduce((sum, num) => sum + num, 0);
    const totalContactsAfter = validNumbersAfterDeduction.reduce((sum, num) => sum + num, 0);
    const totalSetsCount = validSetsCount + invalidSetsCount;
    const totalGroupSetCost = validSetsCount * groupSetCost;

    const totalIncome = Math.max(0, (totalContactsBefore * ratePerContact) - totalGroupSetCost);
    const finalBill = Math.max(0, (totalContactsAfter * ratePerContact) - totalGroupSetCost);

    return {
        totalContactsBefore,
        expressionBefore: expressionParts.join("+") || "N/A",
        totalContactsAfter,
        expressionAfter: expressionPartsAfterDeduction.join("+") || "N/A",
        validSetsCount,
        invalidSetsCount,
        totalSetsCount,
        totalGroupSetCost: `${currencySymbol}${totalGroupSetCost.toFixed(2)}`,
        totalIncome: `${currencySymbol}${totalIncome.toFixed(2)}`,
        finalBill: `${currencySymbol}${finalBill.toFixed(2)}`,
        finalList: finalList.join("\n")
    };
}

// Add the webhook handling logic
// This is the function Vercel will call
module.exports = async (req, res) => {
    try {
        await bot.handleUpdate(req.body);
        res.status(200).send('OK');
    } catch (error) {
        console.error('Webhook error:', error);
        res.status(500).send('Internal Server Error');
    }
};

// All other bot handlers (start, command, on, callback_query)
// are defined here, BEFORE module.exports.
// This ensures they are registered when the function is initialized.

bot.start(async (ctx) => {
    const chatId = ctx.chat.id;
    userData[chatId] = { step: 'RATE' };
    ctx.reply('Welcome to the Contact Sum Calculator Bot! Let\'s get started.\n\nPlease enter the rate per contact (e.g., 0.50).');
});

bot.command('reset', async (ctx) => {
    const chatId = ctx.chat.id;
    userData[chatId] = { step: 'RATE' };
    ctx.reply('The calculator has been reset. Please enter the rate per contact again to start a new calculation.');
});

bot.on('text', async (ctx) => {
    const chatId = ctx.chat.id;
    const message = ctx.message.text;
    
    // Load state from in-memory object
    let userSessionData = userData[chatId];
    if (!userSessionData) {
        userSessionData = { step: 'RATE' };
        userData[chatId] = userSessionData;
    }
    
    const currentStep = userSessionData.step;

    try {
        switch (currentStep) {
            case 'RATE':
                if (!isNumeric(message)) {
                    return ctx.reply('Invalid input. Please enter a valid number for the rate per contact.');
                }
                userSessionData.ratePerContact = parseFloat(message);
                userSessionData.step = 'DEDUCTION';
                ctx.reply('Got it! Now, please enter the deduction per valid set (e.g., 5).');
                break;

            case 'DEDUCTION':
                if (!isNumeric(message)) {
                    return ctx.reply('Invalid input. Please enter a valid number for the deduction.');
                }
                userSessionData.deduction = parseInt(message);
                userSessionData.step = 'GROUP_COST';
                ctx.reply('Thanks! Now, enter the group set cost (e.g., 10).');
                break;

            case 'GROUP_COST':
                if (!isNumeric(message)) {
                    return ctx.reply('Invalid input. Please enter a valid number for the group set cost.');
                }
                userSessionData.groupSetCost = parseFloat(message);
                userSessionData.step = 'LIMIT_DECISION';
                ctx.reply('Great! Do you want to apply a contact limit? (yes/no)', {
                    reply_markup: {
                        inline_keyboard: [
                            [{ text: 'Yes', callback_data: 'limit_yes' }],
                            [{ text: 'No', callback_data: 'limit_no' }]
                        ]
                    }
                });
                break;

            case 'LIMIT_AMOUNT':
                if (!isNumeric(message)) {
                    return ctx.reply('Invalid input. Please enter a valid number for the contact limit.');
                }
                userSessionData.limitAmount = parseInt(message);
                userSessionData.step = 'CURRENCY';
                ctx.reply('Thanks! Now, please select the currency (USD/INR).', {
                    reply_markup: {
                        inline_keyboard: [
                            [{ text: 'USD', callback_data: 'currency_usd' }],
                            [{ text: 'INR', callback_data: 'currency_inr' }]
                        ]
                    }
                });
                break;

            case 'SET_LIST':
                if (!message.trim().includes('\n')) {
                    return ctx.reply('Please send the list of sets. You can copy-paste multiple lines at once.');
                }
                
                const userSets = message.split('\n');
                const result = calculateTotal(
                    userSets,
                    userSessionData.ratePerContact,
                    userSessionData.deduction,
                    userSessionData.groupSetCost,
                    userSessionData.applyLimit,
                    userSessionData.limitAmount,
                    userSessionData.currency
                );
                
                let finalMessage =
                    `📊 <b>Total Contacts Before Deduction</b>\n` +
                    `Total: <b>${result.totalContactsBefore}</b>\n` +
                    `Expression: <i>${result.expressionBefore}</i>\n\n` +
                    `📉 <b>Total Contacts After Deduction</b>\n` +
                    `Total: <b>${result.totalContactsAfter}</b>\n` +
                    `Expression: <i>${result.expressionAfter}</i>\n\n` +
                    `✅ <b>Valid Sets</b>: ${result.validSetsCount} 🟢\n` +
                    `❌ <b>Invalid Sets</b>: ${result.invalidSetsCount} 🔴\n` +
                    `🔢 <b>Total Sets</b>: ${result.totalSetsCount}\n\n` +
                    `💰 <b>Total Group Set Cost</b>: ${result.totalGroupSetCost}\n` +
                    `📈 <b>Total Income</b>: ${result.totalIncome}\n` +
                    `💳 <b>Final Bill</b>: ${result.finalBill}\n\n` +
                    `📝 <b>Final List of Sets:</b>\n${result.finalList}`;
                
                await ctx.replyWithHTML(finalMessage, {
                    reply_markup: {
                        inline_keyboard: [
                            [{ text: 'Start New Calculation', callback_data: '/reset' }]
                        ]
                    }
                });

                userSessionData.step = 'RATE'; // Reset for a new calculation
                break;

            default:
                ctx.reply('I\'m not sure what to do. Please type /reset to start over.');
                break;
        }
    } catch (error) {
        console.error('Error in text handler:', error);
        ctx.reply('Oops! An error occurred. Please try again. You can type /reset to start over.');
    }
});

bot.on('callback_query', async (ctx) => {
    const data = ctx.callbackQuery.data;
    const chatId = ctx.chat.id;
    let userSessionData = userData[chatId] || { step: 'RATE' };
    
    switch (data) {
        case 'limit_yes':
            userSessionData.applyLimit = true;
            userSessionData.step = 'LIMIT_AMOUNT';
            ctx.answerCbQuery();
            ctx.editMessageText('You have selected to apply a contact limit. Please enter the contact limit (e.g., 40).');
            break;
        case 'limit_no':
            userSessionData.applyLimit = false;
            userSessionData.step = 'CURRENCY';
            ctx.answerCbQuery();
            ctx.editMessageText('You have selected not to apply a contact limit.');
            ctx.reply('No problem! Let\'s move on. Please select the currency (USD/INR).', {
                reply_markup: {
                    inline_keyboard: [
                        [{ text: 'USD', callback_data: 'currency_usd' }],
                        [{ text: 'INR', callback_data: 'currency_inr' }]
                    ]
                }
            });
            break;
        case 'currency_usd':
            userSessionData.currency = '$';
            userSessionData.step = 'SET_LIST';
            ctx.answerCbQuery();
            ctx.editMessageText('You have selected USD. Great choice! Now, please send the list of sets. You can copy-paste multiple lines at once.');
            break;
        case 'currency_inr':
            userSessionData.currency = '₹';
            userSessionData.step = 'SET_LIST';
            ctx.answerCbQuery();
            ctx.editMessageText('You have selected INR. Great choice! Now, please send the list of sets. You can copy-paste multiple lines at once.');
            break;
        case '/reset':
            ctx.answerCbQuery();
            ctx.editMessageText('The calculator has been reset. Please enter the rate per contact again to start a new calculation.');
            userSessionData.step = 'RATE';
            break;
    }
});

// At the very end of api/webhook.js
module.exports = async (req, res) => {
  try {
    await bot.handleUpdate(req.body, res);
  } catch (err) {
    console.error("Error handling update:", err);
  }
};