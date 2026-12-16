package vn.unit.affordability.financial.validator;

import lombok.Builder;
import lombok.Value;

import java.time.YearMonth;

@Value
@Builder
public class ValidationIssue {

    ValidationRuleCode code;
    ValidationSeverity severity;
    ValidationDomain domain;
    String targetId;
    YearMonth period;
    String message;
}
