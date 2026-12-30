import { randomUUID } from 'node:crypto';

import { connectMongo } from '@src/config/db';
import { env } from '@src/config/env';
import { categoryRepository } from '@src/repositories/category/repository';
import { dietaryMarkerRepository } from '@src/repositories/dietaryMarker/repository';
import { organizationRepository } from '@src/repositories/organization/repository';
import { productRepository } from '@src/repositories/product/repository';
import { productModifierRepository } from '@src/repositories/productModifier/repository';
import { storeRepository } from '@src/repositories/store/repository';
import { tagRepository } from '@src/repositories/tag/repository';
import { logger } from '@src/utils/logger';
import mongoose from 'mongoose';

import { diets, menu, modifiers, tags } from './rechaoMenu';

const storeName = '巷口熱炒';
const localized = (name: string) => ({ 'zh-TW': name });
const productCount = menu.reduce(
  (sum, section) => sum + section.items.length,
  0,
);

async function seed(organizationId: string) {
  const org = await organizationRepository.findById(organizationId);
  if (org?.status !== 'active') throw new Error('找不到啟用中的組織');
  let offset = 0;
  while (true) {
    const { stores, total } = await storeRepository.listByOrganization({
      organizationId,
      offset,
      limit: 50,
    });
    const existing = stores.find(
      (store) => store.profile.displayName['zh-TW'] === storeName,
    );
    if (existing) return { skipped: true, storeId: existing.id };
    offset += stores.length;
    if (!stores.length || offset >= total) break;
  }
  const markers = await dietaryMarkerRepository.list({});
  const dietIds: Record<string, string> = {};
  for (const [key, { name }] of Object.entries(diets)) {
    const existing = markers.find((marker) => marker.key === key);
    if (existing && !existing.isActive)
      throw new Error(`飲食標記已停用：${key}`);
    const marker =
      existing ??
      (await dietaryMarkerRepository.create({ key, name, type: 'dietary' }));
    dietIds[key] = marker.id;
  }
  const store = await storeRepository.create({
    organizationId,
    profile: {
      displayName: localized(storeName),
      description: localized('台式海鮮熱炒、家常下酒菜與共享鍋物。'),
    },
    locale: { defaultLocale: 'zh-TW', supportedLocales: ['zh-TW'] },
    operation: {
      businessHours: Array.from({ length: 7 }, (_, dayOfWeek) => ({
        dayOfWeek,
        isOpen: true,
        openTime: '17:00',
        closeTime: '23:30',
      })),
      serviceFeeRate: 0,
      orderModes: [
        { type: 'dine_in', isEnabled: true, checkoutMode: 'pay_later' },
        { type: 'takeaway', isEnabled: true, checkoutMode: 'pay_first' },
      ],
    },
  });
  const scope = { organizationId, storeId: store.id };
  const tagIds: Record<string, string> = {};
  for (const [name, color] of Object.entries(tags)) {
    tagIds[name] = (
      await tagRepository.create({ ...scope, name: localized(name), color })
    ).id;
  }
  const modifierIds: Record<string, string> = {};
  for (const [name, group] of Object.entries(modifiers)) {
    modifierIds[name] = (
      await productModifierRepository.create({
        ...scope,
        ...group,
        name: localized(name),
        options: group.options.map(([label, priceAdjustment = 0], index) => ({
          id: `product-modifier-option-${randomUUID()}`,
          name: localized(label),
          priceAdjustment,
          isDefault:
            name !== '料理方式' && group.minSelect === 1 && index === 0,
          isActive: true,
          isSoldOut: false,
        })),
      })
    ).id;
  }
  for (const [displayOrder, section] of menu.entries()) {
    const category = await categoryRepository.create({
      ...scope,
      name: localized(section.name),
      displayOrder: displayOrder + 1,
    });
    for (const [name, price, featured, diet] of section.items) {
      const labels = featured ? ['招牌', ...section.labels] : section.labels;
      await productRepository.create({
        ...scope,
        name: localized(name),
        price,
        ...(section.description
          ? { description: localized(section.description) }
          : {}),
        ...(diet
          ? {
              dietaryMarkerIds: [dietIds[diet]!],
              description: localized(
                diets[diet].description + '與葷食共用廚房。',
              ),
            }
          : {}),
        categoryIds: [category.id],
        modifierIds: section.choices.map((key) => modifierIds[key]!),
        tagIds: labels.map((key) => tagIds[key]!),
        status: 'published',
        isActive: true,
      });
    }
  }
  return { ...scope, productCount };
}

async function run() {
  const [flag, organizationId, ...extra] = process.argv.slice(2);
  if (flag === undefined) {
    process.stdout.write(
      '料理方式（必選一）｜' +
        modifiers.料理方式.options.map(([label]) => label).join('、') +
        '\n',
    );
    for (const section of menu)
      process.stdout.write(
        `${section.name}（${section.choices.join('、')}） ｜ ${section.items.map(([name, price, , diet]) => (diet ? '[' + diets[diet].name['zh-TW'] + ']' : '') + name + ' $' + price).join('、')}\n`,
      );
    process.stdout.write(
      `${productCount} 道，僅預覽。寫入請加 --apply <organizationId>\n`,
    );
    return;
  }
  if (flag !== '--apply' || !organizationId || extra.length)
    throw new Error('Usage: seed:rechao --apply <organizationId>');
  if (
    env.NODE_ENV === 'production' ||
    !/^mongodb:\/\/(localhost|127\.0\.0\.1):27017\/app_db(\?replicaSet=rs0)?$/.test(
      env.MONGODB_URI,
    )
  )
    throw new Error('僅支援本機 Docker app_db');
  mongoose.set('transactionAsyncLocalStorage', true);
  try {
    await connectMongo();
    const result = await mongoose.connection.transaction(() =>
      seed(organizationId),
    );
    logger.info(result, storeName);
  } finally {
    await mongoose.disconnect();
  }
}
void run().catch((err: unknown) => {
  logger.error({ err }, '熱炒店匯入失敗');
  process.exitCode = 1;
});
