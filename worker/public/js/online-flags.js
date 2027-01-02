// What a driver asks for beside steering and pedals, in the flags of a command. Bits 0 to 4 belong to the car.
// Bit 5 alone means retire, 6 and 7 delegate pedal pressure, 8 and 9 are the two steps of steering help.
export const RETIRE = 32, ABS = 64, TC = 128;
export const STEER_SOFT = 0x100, STEER_FULL = 0x200;
