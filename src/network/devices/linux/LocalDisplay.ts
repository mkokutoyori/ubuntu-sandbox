export const LOCAL_X_DISPLAY = ':0';

const LOCAL_DISPLAY_NAME = /^(?:unix)?:0(?:\.0)?$/;

export const namesLocalDisplay = (name: string): boolean => LOCAL_DISPLAY_NAME.test(name);
