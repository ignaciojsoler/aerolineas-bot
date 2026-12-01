const store = require('./store');

/**
 * Wrapper compatible con el módulo config anterior, respaldado por el store persistente.
 */
module.exports = {
    get email() {
        return store.getConfig().email;
    },
    get bot() {
        return store.getConfig().bot;
    },
    get search() {
        return store.getConfig().search;
    },
    get api() {
        return store.getConfig().api;
    },
    store
};
