const test = require('node:test');
const assert = require('node:assert/strict');
const DeliveryRequest = require('../models/DeliveryRequest');
const User = require('../models/User');
const { deliveryWeight } = require('../services/deliveryWeight');
const { isVerifiedRider } = require('../services/riderVerification');

const CLIENT_ID = '111111111111111111111111';
const RIDER_ID = '222222222222222222222222';

const makeDelivery = (overrides = {}) =>
  new DeliveryRequest({
    client: CLIENT_ID,
    title: 'Test delivery',
    parcelCategory: 'small_parcel',
    weightKg: 1,
    status: 'bidding',
    pickup: {
      address: '14 Example Road, Harare',
      coordinates: [31.05, -17.82],
      contactName: 'Pickup contact',
      contactPhone: '0771234567',
    },
    dropoff: {
      address: '7 Sample Street, Harare',
      coordinates: [31.06, -17.83],
      contactName: 'Dropoff contact',
      contactPhone: '0777654321',
    },
    ...overrides,
  });

test('food and medicine weights are not exposed as measured values', () => {
  for (const parcelCategory of ['food', 'medicine']) {
    const delivery = makeDelivery({ parcelCategory, weightKg: deliveryWeight(parcelCategory, 8) });
    assert.equal(delivery.weightKg, 1);
    assert.equal(delivery.toPublic().weightKg, null);
  }
});

test('unlocking a delivery reveals route addresses but not contact details', () => {
  const delivery = makeDelivery();
  const unlocked = delivery.toPublic({ unlocked: true, viewer: { _id: RIDER_ID } });

  assert.equal(unlocked.pickup.address, '14 Example Road, Harare');
  assert.equal(unlocked.pickup.contactPhone, '');
  assert.equal(unlocked.dropoff.contactPhone, '');
  assert.equal(unlocked.client.phone, '');
});

test('only the client and assigned rider receive stop contact details', () => {
  const delivery = makeDelivery({ assignedRider: RIDER_ID, status: 'assigned' });
  const assignedView = delivery.toPublic({ viewer: { _id: RIDER_ID } });
  const clientView = delivery.toPublic({ viewer: { _id: CLIENT_ID } });
  const unrelatedView = delivery.toPublic({ unlocked: true, viewer: { _id: '333333333333333333333333' } });

  assert.equal(assignedView.pickup.contactPhone, '0771234567');
  assert.equal(assignedView.dropoff.contactPhone, '0777654321');
  assert.equal(clientView.pickup.contactPhone, '0771234567');
  assert.equal(unrelatedView.pickup.contactPhone, '');
});

test('public rider profile never includes a national ID number', () => {
  const rider = new User({
    name: 'Rider Name',
    email: 'rider@example.com',
    password: 'not-a-real-password',
    role: 'rider',
    riderVerification: {
      status: 'verified',
      idNumber: '63-123456-A-63',
      vehicleRegistration: 'ABC 1234',
      profilePhoto: '444444444444444444444444',
    },
  });
  const profile = rider.toPublic();

  assert.equal(profile.riderVerification.status, 'verified');
  assert.equal(profile.riderVerification.vehicleRegistration, 'ABC 1234');
  assert.equal(Object.hasOwn(profile.riderVerification, 'idNumber'), false);
});

test('only verified rider accounts pass the rider verification check', () => {
  assert.equal(isVerifiedRider({ role: 'rider', riderVerification: { status: 'verified' } }), true);
  assert.equal(isVerifiedRider({ role: 'rider', riderVerification: { status: 'pending' } }), false);
  assert.equal(isVerifiedRider({ role: 'client', riderVerification: { status: 'verified' } }), false);
});
