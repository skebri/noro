import type {InputHTMLAttributes, ReactElement} from 'react';
import type {FieldValues, Path, RegisterOptions, UseFormRegister} from 'react-hook-form';

import classes from './styles.module.scss';

// `name` is omitted from the native attributes so it does not intersect with
// InputHTMLAttributes' `name?: string`, which would widen the register() field
// name to `(string | undefined) & Path<TFormValues>` and break `rules` typing.
type Props<TFormValues extends FieldValues> = Omit<InputHTMLAttributes<HTMLInputElement>, 'name'> & {
	name: Path<TFormValues>;
	label?: string;
	description?: string;
	errorMessage?: string | undefined;
	isFullWidth?: boolean;
	isDisabled?: boolean;
	rules?: RegisterOptions<TFormValues, Path<TFormValues>>;
	register?: UseFormRegister<TFormValues>;
};

type TextInputProps<TFormValues extends FieldValues> = Omit<Props<TFormValues>, 'disabled'>;

const TextInput = <TFormValues extends Record<string, unknown>>(props: TextInputProps<TFormValues>): ReactElement => {
	const {register, rules, isFullWidth, isDisabled, errorMessage, description, name, label, ...inputProps} = props;
	const errorId = `${String(name)}-error`;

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
			{label ? (
				<label htmlFor={name} className={classes.label}>
					{label}
				</label>
			) : null}
			<input
				id={name}
				disabled={isDisabled}
				aria-label={label ? undefined : (inputProps['aria-label'] ?? (typeof inputProps.placeholder === 'string' ? inputProps.placeholder : undefined))}
				aria-invalid={errorMessage ? true : undefined}
				aria-describedby={errorMessage ? errorId : undefined}
				{...register?.(name, rules)}
				{...inputProps}
			/>
			{description ? <div className={classes.description}>{description}</div> : null}
			{errorMessage ? <div id={errorId} className={classes.error}>{errorMessage}</div> : null}
		</div>
	);
};

TextInput.displayName = 'TextInput';

export {TextInput, type TextInputProps};
