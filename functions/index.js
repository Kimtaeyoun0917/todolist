const admin = require('firebase-admin');
admin.initializeApp();

const authFunctions = require('./auth');
const taskFunctions = require('./tasks');
const pointFunctions = require('./points');
const rewardFunctions = require('./rewards');

exports.createFamily = authFunctions.createFamily;
exports.createInviteCode = authFunctions.createInviteCode;
exports.requestJoinByInvite = authFunctions.requestJoinByInvite;
exports.processJoinRequest = authFunctions.processJoinRequest;
exports.setMemberActiveStatus = authFunctions.setMemberActiveStatus;

exports.generateDailyTasksScheduled = taskFunctions.generateDailyTasksScheduled;
exports.ensureDailyTasks = taskFunctions.ensureDailyTasks;
exports.toggleTaskCompletion = taskFunctions.toggleTaskCompletion;

exports.adjustChildPoints = pointFunctions.adjustChildPoints;

exports.requestRedemption = rewardFunctions.requestRedemption;
exports.processRedemption = rewardFunctions.processRedemption;
