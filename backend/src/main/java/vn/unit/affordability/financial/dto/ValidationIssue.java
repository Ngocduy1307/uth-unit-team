package vn.unit.affordability.financial.dto;

import vn.unit.affordability.financial.enums.ValidationDomain;
import vn.unit.affordability.financial.enums.ValidationRuleCode;
import vn.unit.affordability.financial.enums.ValidationSeverity;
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
