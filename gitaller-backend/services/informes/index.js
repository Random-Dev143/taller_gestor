'use strict';
const { getFinanciero } = require('./financiero');
const { getOperativo } = require('./operativo');
const { getTaller } = require('./taller');

const motivos = require('./motivos');

module.exports = { motivos, getFinanciero, getOperativo, getTaller };
