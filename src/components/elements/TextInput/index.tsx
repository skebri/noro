import type {InputHTMLAttributes, ReactElement} from 'react';
import type {FieldValues, Path, RegisterOptions, UseFormRegister} from 'react-hook-form';

import classes from './styles.module.scss';

// `name` is omitted from the native attributes so it does not intersect with
// InputHTMLAttributes' `name?: string`, which would widen the register() field
// name to `(string | undefined) & Path<TFormValues>` and break `rules` typing.
type Props<TFormValues extends FieldValues> = Omit<InputHTMLAttributes<HTMLInputElement>, 'name'> & {
	name: Path<TFormValues>;
	description?: string;
	errorMessage?: string | undefined;
	isFullWidth?: boolean;
	isDisabled?: boolean;
	rules?: RegisterOptions<TFormValues, Path<TFormValues>>;
	register?: UseFormRegister<TFormValues>;
};

type TextInputProps<TFormValues extends FieldValues> = Omit<Props<TFormValues>, 'disabled'>;

const TextInput = <TFormValues extends Record<string, unknown>>(props: TextInputProps<TFormValues>): ReactElement => {
	const {register, rules, isFullWidth, isDisabled, errorMessage, description, name, ...inputProps} = props;

	return (
		<div
			className={[
				classes.input,
				isDisabled ? classes.input__disabled : '',
				isFullWidth ? classes.input__fullWidth : '',
				errorMessage ? classes.input__error : '',
			]
				.join(' ')
				.trim()}
		>
			<input id={name} disabled={isDisabled} {...register?.(name, rules)} {...inputProps} />
			{description && <div className={classes.description}>{description}</div>}
			{errorMessage && <div className={classes.error}>{errorMessage}</div>}
		</div>
	);
};

TextInput.displayName = 'TextInput';

export {TextInput, type TextInputProps};
