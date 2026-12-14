const { EconomyRepository } = require('./economyRepository');
const { EconomyService } = require('./economyService');
const { DailyService } = require('./dailyService');
const { ShopService } = require('./shopService');
const { VoiceRewardsService } = require('./voiceRewardsService');
const registry = require('./namePlateRegistry');
const renderer = require('./namePlateRenderer');

const repository = new EconomyRepository();
const economyService = new EconomyService(repository);
const dailyService = new DailyService(economyService);
const shopService = new ShopService(economyService);
const voiceRewardsService = new VoiceRewardsService(economyService);

module.exports = {
    repository,
    economyService,
    dailyService,
    shopService,
    voiceRewardsService,
    registry,
    renderer
};
