package vn.unit.affordability.dossier.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;
import vn.unit.affordability.dossier.model.DossierDocument;

import java.util.List;
import java.util.Optional;

@Repository
public interface DossierDocumentRepository extends JpaRepository<DossierDocument, String> {

    List<DossierDocument> findByDossierIdOrderByUploadedAtDesc(String dossierId);

    List<DossierDocument> findByDossierIdAndStatusNotOrderByUploadedAtDesc(String dossierId, String status);

    Optional<DossierDocument> findByIdAndDossierId(String id, String dossierId);

    Optional<DossierDocument> findByIdAndDossierIdAndStatusNot(String id, String dossierId, String status);
}
