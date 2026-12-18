package vn.unit.affordability.shared.audit.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.stereotype.Repository;
import vn.unit.affordability.shared.audit.model.AuditLog;

import java.util.Collection;
import java.util.List;

@Repository
public interface AuditLogRepository extends JpaRepository<AuditLog, String>, JpaSpecificationExecutor<AuditLog> {

    List<AuditLog> findByDossierIdOrderByCreatedAtDesc(String dossierId);

    List<AuditLog> findByDossierIdAndActionInOrderByCreatedAtDesc(String dossierId, Collection<String> actions);

    List<AuditLog> findByEntityNameAndEntityIdOrderByCreatedAtDesc(String entityName, String entityId);
}
