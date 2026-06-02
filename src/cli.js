#!/usr/bin/env node

// 命令行入口。
// 这个文件把“账号解析、账号检查、验证码轮询、批量注册”串起来，
// 对应原项目里 background + helper + verification-flow 的组合职责。

import fs from 'node:fs/promises';
import { parseAccountLines, describeAccount } from './account-parser.js';
import { LabMailClient } from './lab-mail-client.js';
import { RegisterClient } from './register-client.js';

async function main() {
  const { command, options } = parseArgs(process.argv.slice(2));
  const accounts = await readAccounts(options.input);
  const baseUrl = options.baseUrl || 'http://127.0.0.1:18080';
  const useRealMail = Boolean(options.useRealMail);

  if (command === 'check') {
    await checkAccounts(accounts, baseUrl, useRealMail);
    return;
  }

  if (command === 'poll') {
    await pollAccounts(accounts, baseUrl, useRealMail);
    return;
  }

  if (command === 'register-batch') {
    await registerBatch(accounts, baseUrl, options, useRealMail);
    return;
  }

  printHelp();
  process.exitCode = 1;
}

async function readAccounts(inputPath) {
  if (!inputPath) {
    throw new Error('缺少 --input accounts.txt');
  }
  const rawText = await fs.readFile(inputPath, 'utf8');
  const accounts = parseAccountLines(rawText);
  if (!accounts.length) {
    throw new Error('账号文件为空。');
  }
  return accounts;
}

async function checkAccounts(accounts, baseUrl, useRealMail) {
  const client = new LabMailClient({ baseUrl, useRealMail, log: consoleVerbose });
  for (const account of accounts) {
    try {
      const result = await client.checkAccount(account);
      console.log(JSON.stringify({
        type: 'check',
        account: describeAccount(account),
        result,
      }, null, 2));
    } catch (error) {
      console.log(JSON.stringify({
        type: 'check',
        account: describeAccount(account),
        ok: false,
        error: error.message,
      }, null, 2));
    }
  }
}

async function pollAccounts(accounts, baseUrl, useRealMail) {
  const client = new LabMailClient({ baseUrl, useRealMail, log: consoleVerbose });
  for (const account of accounts) {
    const result = await client.pollVerificationCode(account, {
      maxAttempts: 5,
      intervalMs: 1000,
    });
    console.log(JSON.stringify({
      type: 'poll',
      account: describeAccount(account),
      result,
    }, null, 2));
  }
}

async function registerBatch(accounts, baseUrl, options, useRealMail) {
  const client = new RegisterClient({ baseUrl, useRealMail, log: consoleVerbose });
  for (const account of accounts) {
    try {
      const result = await client.registerWithEmailAccount(account, {
        password: options.password || account.password || 'Test123456!',
        maxAttempts: Number(options.maxAttempts || 10),
        intervalMs: Number(options.intervalMs || 1500),
      });
      console.log(JSON.stringify({
        type: 'register',
        account: describeAccount(account),
        result,
      }, null, 2));
    } catch (error) {
      console.log(JSON.stringify({
        type: 'register',
        account: describeAccount(account),
        ok: false,
        error: error.message,
      }, null, 2));
    }
  }
}

function parseArgs(args) {
  const command = args[0] || '';
  const options = {};
  for (let index = 1; index < args.length; index += 1) {
    const item = args[index];
    if (!item.startsWith('--')) continue;
    const key = item.slice(2).replace(/-([a-z])/g, (_, char) => char.toUpperCase());
    const next = args[index + 1];
    if (!next || next.startsWith('--')) {
      options[key] = true;
    } else {
      options[key] = next;
      index += 1;
    }
  }
  return { command, options };
}

function printHelp() {
  console.log(`
用法:
  node src/cli.js check --input accounts.txt --base-url http://127.0.0.1:18080
  node src/cli.js poll --input accounts.txt --base-url http://127.0.0.1:18080
  node src/cli.js register-batch --input accounts.txt --base-url http://127.0.0.1:18080 --password Test123456!

真实 Outlook 邮箱模式 (使用 Microsoft Graph API 读取真实收件箱):
  node src/cli.js check --input accounts.txt --use-real-mail
  node src/cli.js poll --input accounts.txt --use-real-mail
  node src/cli.js register-batch --input accounts.txt --base-url http://127.0.0.1:18080 --password Test123456! --use-real-mail
`);
}

function consoleVerbose(message) {
  console.error(message);
}

main().catch((error) => {
  console.error(error.message || error);
  process.exitCode = 1;
});

