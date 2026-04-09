'use strict';

function normalizeEntityId(value) {
  return String(value || '').trim().toLowerCase();
}

function slugify(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function inferDomain(entityId) {
  const normalized = normalizeEntityId(entityId);
  const dotIndex = normalized.indexOf('.');
  if (dotIndex < 1) {
    return '';
  }
  return normalized.slice(0, dotIndex);
}

function toPercent(value, maxValue) {
  const number = Number(value);
  if (!Number.isFinite(number)) {
    return null;
  }
  const upperBound = Number.isFinite(Number(maxValue)) && Number(maxValue) > 0 ? Number(maxValue) : 100;
  const percent = Math.round((number / upperBound) * 100);
  return Math.max(0, Math.min(100, percent));
}

function toBooleanState(value, truthyValues, falsyValues) {
  const normalized = String(value || '').trim().toLowerCase();
  if (truthyValues.indexOf(normalized) >= 0) {
    return true;
  }
  if (falsyValues.indexOf(normalized) >= 0) {
    return false;
  }
  return null;
}

function cloneEntity(candidate, configuredEntityId) {
  if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
    return null;
  }

  if (candidate.new_state && typeof candidate.new_state === 'object') {
    return cloneEntity(candidate.new_state, configuredEntityId);
  }

  const entityId = normalizeEntityId(candidate.entity_id || configuredEntityId || '');
  const attributes = candidate.attributes && typeof candidate.attributes === 'object'
    ? { ...candidate.attributes }
    : {};

  if (!entityId) {
    if (Object.keys(attributes).length < 1 && typeof candidate.state === 'undefined') {
      return null;
    }
  }

  return {
    entity_id: entityId,
    state: typeof candidate.state === 'undefined' ? '' : candidate.state,
    attributes,
    last_changed: candidate.last_changed || null,
    last_updated: candidate.last_updated || null,
  };
}

function extractHaEntity(msg, configuredEntityId) {
  const candidates = [
    msg && msg.haEntity,
    msg && msg.entity,
    msg && msg.data && msg.data.new_state,
    msg && msg.payload && msg.payload.data && msg.payload.data.new_state,
    msg && msg.payload && msg.payload.event && msg.payload.event.new_state,
    msg && msg.payload,
  ];

  for (const candidate of candidates) {
    const entity = cloneEntity(candidate, configuredEntityId);
    if (entity) {
      return entity;
    }
  }

  return null;
}

function resolveFriendlyName(entity, fallbackName) {
  const attributes = entity && entity.attributes && typeof entity.attributes === 'object'
    ? entity.attributes
    : {};
  return String(
    fallbackName
    || attributes.friendly_name
    || attributes.name
    || entity.entity_id
    || ''
  ).trim();
}

function resolveDeviceId(entityId, explicitDeviceId) {
  const normalizedExplicit = String(explicitDeviceId || '').trim();
  if (normalizedExplicit) {
    return normalizedExplicit;
  }
  const slug = slugify(entityId);
  return slug ? `ha_${slug}` : '';
}

function normalizeClimateMode(mode) {
  const normalized = String(mode || '').trim().toLowerCase();
  if (!normalized || normalized === 'off') {
    return '';
  }

  const aliases = {
    heat_cool: 'auto',
    fan: 'fan_only'
  };

  return aliases[normalized] || normalized;
}

function dedupeValues(values) {
  return values.filter((value, index) => value && values.indexOf(value) === index);
}

function buildDeviceForLight(entity, options) {
  const brightnessPct = toPercent(entity.attributes.brightness, 255);
  const capabilities = [
    {
      type: 'devices.capabilities.on_off',
      retrievable: true,
      reportable: true,
      parameters: { instance: 'on' }
    }
  ];
  const state = {
    on: toBooleanState(entity.state, ['on'], ['off', 'unavailable', 'unknown']) === true
  };

  if (brightnessPct !== null) {
    capabilities.push({
      type: 'devices.capabilities.range',
      retrievable: true,
      reportable: true,
      parameters: {
        instance: 'brightness',
        random_access: true,
        range: { min: 0, max: 100, precision: 1 }
      }
    });
    state.brightness = brightnessPct;
  }

  return {
    type: 'devices.types.light',
    capabilities,
    properties: [],
    state,
    domain: 'light'
  };
}

function buildDeviceForSwitch(entity, domain) {
  return {
    type: domain === 'input_boolean' ? 'devices.types.switch' : 'devices.types.switch',
    capabilities: [
      {
        type: 'devices.capabilities.on_off',
        retrievable: true,
        reportable: true,
        parameters: { instance: 'on' }
      }
    ],
    properties: [],
    state: {
      on: toBooleanState(entity.state, ['on'], ['off', 'unavailable', 'unknown']) === true
    },
    domain
  };
}

function buildDeviceForMediaPlayer(entity) {
  const attributes = entity.attributes || {};
  const capabilities = [
    {
      type: 'devices.capabilities.on_off',
      retrievable: true,
      reportable: true,
      parameters: { instance: 'on' }
    }
  ];
  const state = {
    on: toBooleanState(entity.state, ['on', 'playing', 'paused', 'idle'], ['off', 'standby', 'unavailable', 'unknown']) === true
  };

  const volumePercent = toPercent(attributes.volume_level, 1);
  if (volumePercent !== null) {
    capabilities.push({
      type: 'devices.capabilities.range',
      retrievable: true,
      reportable: true,
      parameters: {
        instance: 'volume',
        random_access: true,
        range: { min: 0, max: 100, precision: 1 }
      }
    });
    state.volume = volumePercent;
  }

  if (typeof attributes.is_volume_muted === 'boolean') {
    capabilities.push({
      type: 'devices.capabilities.toggle',
      retrievable: true,
      reportable: true,
      parameters: { instance: 'mute' }
    });
    state.mute = attributes.is_volume_muted;
  }

  const deviceClass = String(attributes.device_class || '').trim().toLowerCase();
  return {
    type: deviceClass === 'tv' ? 'devices.types.media_device.tv' : 'devices.types.media_device',
    capabilities,
    properties: [],
    state,
    domain: 'media_player'
  };
}

function buildDeviceForClimate(entity) {
  const attributes = entity.attributes || {};
  const capabilities = [
    {
      type: 'devices.capabilities.on_off',
      retrievable: true,
      reportable: true,
      parameters: { instance: 'on' }
    }
  ];
  const state = {
    on: toBooleanState(entity.state, ['heat', 'cool', 'dry', 'fan_only', 'auto', 'eco'], ['off', 'unavailable', 'unknown']) === true
  };

  const minTemp = Number(attributes.min_temp);
  const maxTemp = Number(attributes.max_temp);
  const targetTemp = Number(attributes.temperature);
  if (Number.isFinite(targetTemp)) {
    capabilities.push({
      type: 'devices.capabilities.range',
      retrievable: true,
      reportable: true,
      parameters: {
        instance: 'temperature',
        random_access: true,
        unit: 'unit.temperature.celsius',
        range: {
          min: Number.isFinite(minTemp) ? minTemp : 16,
          max: Number.isFinite(maxTemp) ? maxTemp : 30,
          precision: 1
        }
      }
    });
    state.temperature = targetTemp;
  }

  const hvacModes = Array.isArray(attributes.hvac_modes)
    ? dedupeValues(attributes.hvac_modes.map(normalizeClimateMode).filter(Boolean))
    : [];
  if (hvacModes.length > 0) {
    capabilities.push({
      type: 'devices.capabilities.mode',
      retrievable: true,
      reportable: true,
      parameters: {
        instance: 'thermostat',
        modes: hvacModes.map((value) => ({ value }))
      }
    });
    const currentMode = normalizeClimateMode(entity.state);
    if (currentMode) {
      state.thermostat = currentMode;
    }
  }

  return {
    type: hvacModes.indexOf('cool') >= 0 || hvacModes.indexOf('dry') >= 0 || hvacModes.indexOf('fan_only') >= 0
      ? 'devices.types.thermostat.ac'
      : 'devices.types.thermostat',
    capabilities,
    properties: [],
    state,
    domain: 'climate'
  };
}

function buildDeviceForCover(entity) {
  const attributes = entity.attributes || {};
  const rawPosition = Number(attributes.current_position);
  const state = {};
  let openValue = null;

  if (Number.isFinite(rawPosition)) {
    openValue = Math.max(0, Math.min(100, Math.round(rawPosition)));
  } else {
    const boolState = toBooleanState(entity.state, ['open', 'opening'], ['closed', 'closing', 'unavailable', 'unknown']);
    if (typeof boolState === 'boolean') {
      openValue = boolState ? 100 : 0;
    }
  }

  if (openValue !== null) {
    state.open = openValue;
  }

  const deviceClass = String(attributes.device_class || '').trim().toLowerCase();
  return {
    type: ['blind', 'curtain', 'shade', 'shutter'].indexOf(deviceClass) >= 0
      ? 'devices.types.openable.curtain'
      : 'devices.types.openable',
    capabilities: [
      {
        type: 'devices.capabilities.range',
        retrievable: true,
        reportable: true,
        parameters: {
          instance: 'open',
          random_access: true,
          range: { min: 0, max: 100, precision: 1 }
        }
      }
    ],
    properties: [],
    state,
    domain: 'cover'
  };
}

function buildYandexMapping(entity, options) {
  const safeOptions = options && typeof options === 'object' ? options : {};
  const entityId = normalizeEntityId(entity && entity.entity_id);
  const domain = inferDomain(entityId);
  let mapped;

  if (domain === 'light') {
    mapped = buildDeviceForLight(entity, safeOptions);
  } else if (domain === 'switch' || domain === 'input_boolean') {
    mapped = buildDeviceForSwitch(entity, domain);
  } else if (domain === 'media_player') {
    mapped = buildDeviceForMediaPlayer(entity);
  } else if (domain === 'climate') {
    mapped = buildDeviceForClimate(entity);
  } else if (domain === 'cover') {
    mapped = buildDeviceForCover(entity);
  } else {
    throw new Error(`Unsupported Home Assistant domain for import: ${domain || 'unknown'}`);
  }

  const deviceId = resolveDeviceId(entityId, safeOptions.deviceId);
  const deviceName = resolveFriendlyName(entity, safeOptions.deviceName);
  const room = String(safeOptions.room || entity.attributes.room || entity.attributes.area_name || '').trim();

  return {
    entity,
    domain: mapped.domain,
    device: {
      id: deviceId,
      name: deviceName,
      description: `Imported from Home Assistant: ${entityId}`,
      room,
      type: mapped.type,
      status_info: { reportable: true },
      capabilities: mapped.capabilities,
      properties: mapped.properties,
      device_info: {
        manufacturer: String(entity.attributes.manufacturer || 'Home Assistant').trim(),
        model: String(entity.attributes.model || entityId).trim(),
        hw_version: String(entity.attributes.hw_version || '').trim() || 'n/a',
        sw_version: String(safeOptions.softwareVersion || '1.1.33').trim()
      },
      state: { ...(mapped.state || {}) }
    },
    state: { ...(mapped.state || {}) }
  };
}

function buildStatePatch(previousState, nextState) {
  const patch = {};
  const before = previousState && typeof previousState === 'object' ? previousState : {};
  const after = nextState && typeof nextState === 'object' ? nextState : {};
  const keys = Array.from(new Set([...Object.keys(before), ...Object.keys(after)]));

  keys.forEach((key) => {
    if (before[key] !== after[key]) {
      patch[key] = after[key];
    }
  });

  return patch;
}

function buildHaServiceCall(domain, service, entityId, data) {
  return {
    domain,
    service,
    data: {
      entity_id: entityId,
      ...(data && typeof data === 'object' ? data : {})
    }
  };
}

function translatePendingActionToHaCalls(pendingAction, context) {
  const safeContext = context && typeof context === 'object' ? context : {};
  const statePatch = pendingAction && pendingAction.state && typeof pendingAction.state === 'object'
    ? pendingAction.state
    : {};
  const entityId = normalizeEntityId(safeContext.entityId || '');
  const domain = String(safeContext.domain || inferDomain(entityId) || '').trim();
  const lastState = safeContext.lastState && typeof safeContext.lastState === 'object'
    ? safeContext.lastState
    : {};
  const calls = [];

  if (!entityId || !domain || Object.keys(statePatch).length < 1) {
    return calls;
  }

  if (domain === 'light') {
    const turnOnData = {};
    let needsTurnOn = false;

    if (Object.prototype.hasOwnProperty.call(statePatch, 'brightness')) {
      const brightness = Number(statePatch.brightness);
      if (Number.isFinite(brightness)) {
        turnOnData.brightness_pct = Math.max(0, Math.min(100, Math.round(brightness)));
        needsTurnOn = true;
      }
    }

    if (Object.prototype.hasOwnProperty.call(statePatch, 'on')) {
      if (statePatch.on) {
        needsTurnOn = true;
      } else {
        calls.push(buildHaServiceCall('light', 'turn_off', entityId));
      }
    }

    if (needsTurnOn) {
      calls.push(buildHaServiceCall('light', 'turn_on', entityId, turnOnData));
    }
  } else if (domain === 'switch' || domain === 'input_boolean') {
    if (Object.prototype.hasOwnProperty.call(statePatch, 'on')) {
      calls.push(buildHaServiceCall(domain, statePatch.on ? 'turn_on' : 'turn_off', entityId));
    }
  } else if (domain === 'media_player') {
    if (Object.prototype.hasOwnProperty.call(statePatch, 'on')) {
      calls.push(buildHaServiceCall('media_player', statePatch.on ? 'turn_on' : 'turn_off', entityId));
    }

    if (Object.prototype.hasOwnProperty.call(statePatch, 'volume')) {
      const volume = Number(statePatch.volume);
      if (Number.isFinite(volume)) {
        calls.push(buildHaServiceCall('media_player', 'volume_set', entityId, {
          volume_level: Math.max(0, Math.min(1, volume / 100))
        }));
      }
    }

    if (Object.prototype.hasOwnProperty.call(statePatch, 'mute')) {
      calls.push(buildHaServiceCall('media_player', 'volume_mute', entityId, {
        is_volume_muted: !!statePatch.mute
      }));
    }
  } else if (domain === 'climate') {
    let nextHvacMode = '';
    if (Object.prototype.hasOwnProperty.call(statePatch, 'thermostat')) {
      nextHvacMode = String(statePatch.thermostat || '').trim();
    } else if (Object.prototype.hasOwnProperty.call(statePatch, 'on')) {
      nextHvacMode = statePatch.on ? String(lastState.thermostat || 'heat').trim() : 'off';
    }

    if (nextHvacMode) {
      calls.push(buildHaServiceCall('climate', 'set_hvac_mode', entityId, {
        hvac_mode: nextHvacMode
      }));
    }

    if (Object.prototype.hasOwnProperty.call(statePatch, 'temperature')) {
      const temperature = Number(statePatch.temperature);
      if (Number.isFinite(temperature)) {
        calls.push(buildHaServiceCall('climate', 'set_temperature', entityId, { temperature }));
      }
    }
  } else if (domain === 'cover') {
    if (Object.prototype.hasOwnProperty.call(statePatch, 'open')) {
      const openValue = statePatch.open;
      if (typeof openValue === 'boolean') {
        calls.push(buildHaServiceCall('cover', openValue ? 'open_cover' : 'close_cover', entityId));
      } else {
        const position = Number(openValue);
        if (Number.isFinite(position)) {
          calls.push(buildHaServiceCall('cover', 'set_cover_position', entityId, {
            position: Math.max(0, Math.min(100, Math.round(position)))
          }));
        }
      }
    }
  }

  return calls;
}

module.exports = {
  buildStatePatch,
  buildYandexMapping,
  extractHaEntity,
  inferDomain,
  normalizeEntityId,
  resolveDeviceId,
  translatePendingActionToHaCalls,
};