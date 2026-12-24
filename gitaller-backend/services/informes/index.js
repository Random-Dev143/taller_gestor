'use strict';
const { getFinanciero, getRankingClientes } = require('./financiero');
const { getOperativo } = require('./operativo');
const { getTaller } = require('./taller');

const motivos = require('./motivos');

module.exports = { motivos, getFinanciero, getRankingClientes, getOperativo, getTaller };
