import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildGroupLinkModal,
  buildScreenshotPromptEmbed,
  buildStaffReviewEmbed,
  buildUberEatsFulfillmentButtons,
} from '../src/utils/uberEatsFlow.js';

for (const fulfillmentType of ['pickup', 'delivery']) {
  test(`${fulfillmentType} asks for only a group link, then checkout totals`, () => {
    const buttons = buildUberEatsFulfillmentButtons()[0].toJSON().components;
    assert.ok(buttons.some(b => b.custom_id === `ubereats_fulfillment_choice:${fulfillmentType}`));
    const modal = buildGroupLinkModal(fulfillmentType).toJSON();
    assert.equal(modal.custom_id, `ubereats_group_link_modal:${fulfillmentType}`);
    const fields = modal.components.flatMap(row => row.components);
    assert.deepEqual(fields.map(f => f.custom_id), ['group_link']);
    assert.equal(fields[0].required, true);

    const prompt = buildScreenshotPromptEmbed(null, { fulfillmentType }).toJSON();
    assert.match(prompt.description, /final Total, fees and taxes/);
    assert.doesNotMatch(prompt.description, /unlock/i);
    const review = buildStaffReviewEmbed(null, null, { fulfillmentType }).toJSON();
    assert.ok(review.fields.some(f => f.name.toLowerCase().includes(fulfillmentType)));
    if (fulfillmentType === 'pickup') assert.doesNotMatch(review.description, /delivery address/i);
  });
}

test('existing group link buttons retain their modal ID', () => {
  assert.equal(buildGroupLinkModal().toJSON().custom_id, 'ubereats_group_link_modal');
});
