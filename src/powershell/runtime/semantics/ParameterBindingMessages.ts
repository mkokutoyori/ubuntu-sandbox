export const INPUT_OBJECT_NOT_BOUND = 'The input object cannot be bound to any parameters for the command either because the command does not '
  + 'take pipeline input or the input and its properties do not match any of the parameters that take pipeline input.';

export const NULL_OR_EMPTY_ARGUMENT = 'The argument is null or empty. Provide an argument that is not null or empty, and then try the command again.';

export function missingMandatoryMessage(parameters: readonly string[]): string {
  return `Cannot process command because of one or more missing mandatory parameters:${parameters.map(name => ` ${name}`).join('')}.`;
}

export function argumentTransformationMessage(parameter: string, detail: string): string {
  return `Cannot process argument transformation on parameter '${parameter}'. ${detail}`;
}

export function argumentValidationMessage(parameter: string, detail: string): string {
  return `Cannot validate argument on parameter '${parameter}'. ${detail}`;
}
