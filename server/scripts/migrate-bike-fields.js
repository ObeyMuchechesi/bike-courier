/* Backfills the bike-specific fields added after launch. Safe to re-run. */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const mongoose = require('mongoose');
const User = require('../models/User');
const DeliveryRequest = require('../models/DeliveryRequest');

const LEGACY_VEHICLES = ['bike', 'motorbike', 'motor bike'];

const run = async () => {
  if (!process.env.MONGODB_URI) {
    console.error('MONGODB_URI is not set.');
    process.exit(1);
  }

  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 15000 });

  const vehicle = await User.updateMany(
    { role: 'rider', $or: [{ vehicleType: { $in: LEGACY_VEHICLES } }, { vehicleType: { $exists: false } }] },
    { $set: { vehicleType: 'motorcycle' } }
  );

  const capacity = await User.updateMany(
    { role: 'rider', carrierCapacityKg: { $exists: false } },
    { $set: { carrierCapacityKg: 5, hasInsulatedBox: false, hasPhoneMount: false } }
  );

  const ratings = await User.updateMany(
    { ratingCount: { $exists: false } },
    { $set: { ratingCount: 0 } }
  );

  const category = await DeliveryRequest.updateMany(
    { parcelCategory: { $exists: false } },
    { $set: { parcelCategory: 'small_parcel' } }
  );

  const weight = await DeliveryRequest.updateMany(
    { weightKg: { $exists: false } },
    { $set: { weightKg: 2 } }
  );

  const flags = await DeliveryRequest.updateMany(
    { isFragile: { $exists: false } },
    { $set: { isFragile: false, requiresInsulatedBag: false, distanceSource: 'estimate' } }
  );

  console.log(
    JSON.stringify(
      {
        ridersVehicleFixed: vehicle.modifiedCount,
        ridersCapacityBackfilled: capacity.modifiedCount,
        ratingCounts: ratings.modifiedCount,
        deliveriesCategory: category.modifiedCount,
        deliveriesWeight: weight.modifiedCount,
        deliveriesFlags: flags.modifiedCount,
      },
      null,
      2
    )
  );

  await mongoose.disconnect();
};

run().catch(async (err) => {
  console.error(err);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
