package vn.unit.affordability.financial.dto;

import vn.unit.affordability.financial.enums.ValidationRuleCode;
import vn.unit.affordability.financial.enums.ValidationSeverity;
import lombok.Value;

import java.util.Collections;
import java.util.List;

@Value
public class ValidationReport {

    boolean canProceedToFormalCalculation;
    List<ValidationIssue> errors;
    List<ValidationIssue> warnings;
    List<ValidationIssue> allIssues;

    public static ValidationReport fromIssues(List<ValidationIssue> issues) {
        List<ValidationIssue> safeList = issues == null ? List.of() : List.copyOf(issues);
        List<ValidationIssue> errs = safeList.stream()
                .filter(i -> i.getSeverity() == ValidationSeverity.ERROR)
                .toList();
        List<ValidationIssue> warns = safeList.stream()
                .filter(i -> i.getSeverity() == ValidationSeverity.WARNING)
                .toList();
        return new ValidationReport(
                errs.isEmpty(),
                Collections.unmodifiableList(errs),
                Collections.unmodifiableList(warns),
                Collections.unmodifiableList(safeList));
    }

    public boolean hasCode(ValidationRuleCode code) {
        return allIssues.stream().anyMatch(i -> i.getCode() == code);
    }
}
