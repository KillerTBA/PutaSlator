const { listPlates, getPlateById } = require('./namePlateRegistry');
const { ensurePreviewCached } = require('./namePlateRenderer');

class ShopService {
    constructor(economyService) {
        this.economyService = economyService;
        this.catalog = listPlates();
    }

    getCatalogSize() {
        return this.catalog.length;
    }

    clampPage(page) {
        const total = this.getCatalogSize();
        if (total <= 0) return 0;
        let next = Number(page) || 0;
        if (!Number.isFinite(next)) next = 0;
        if (next < 0) next = 0;
        if (next >= total) next = total - 1;
        return next;
    }

    getPlateAtPage(page) {
        return this.catalog[this.clampPage(page)] || null;
    }

    async getViewModel(guildId, userId, page) {
        const safePage = this.clampPage(page);
        const plate = this.getPlateAtPage(safePage);
        const user = await this.economyService.getUser(guildId, userId);
        const previewPath = plate ? await ensurePreviewCached(plate.id) : null;
        const owned = Boolean(plate && user.inventory.includes(plate.id));
        const equipped = Boolean(plate && user.equippedPlateId === plate.id);

        return {
            page: safePage,
            total: this.getCatalogSize(),
            plate,
            owned,
            equipped,
            balance: user.credits,
            previewPath
        };
    }

    async buy(guildId, userId, plateId) {
        const plate = getPlateById(plateId);
        if (!plate) return { ok: false, reason: 'invalid_plate' };
        return this.economyService.purchasePlate(guildId, userId, plateId);
    }
}

module.exports = {
    ShopService
};
