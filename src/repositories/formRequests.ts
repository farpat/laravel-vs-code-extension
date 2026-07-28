import { repository } from ".";
import { runInLaravel, template } from "../support/php";

export interface FormRequestKey {
    name: string;
    rules: string;
    line: number;
}

export interface FormRequest {
    path: string;
    keys: FormRequestKey[];
}

export interface FormRequests {
    [className: string]: FormRequest;
}

/**
 * The inputs a form request declares, keyed by class name: the rules are read from the
 * application itself because a request may build them from anything it likes.
 */
export const getFormRequests = repository<FormRequests>({
    load: () =>
        runInLaravel<FormRequests>(template("formRequests"), "Form requests"),
    pattern: "app/{,**/}*Request.php",
    itemsDefault: {},
});
